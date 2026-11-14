import { z } from 'zod';
import type {
  CurrentWeather,
  DailyWeather,
  HourlyWeather,
  WeatherForecast,
} from '@astranet/shared';

// Invalid or missing measurements become null without shifting the remaining rows.
const number = z.number().finite();
const measurement = number
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);
const percent = number
  .min(0)
  .max(100)
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);
const nonnegative = number
  .nonnegative()
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);
const code = number
  .int()
  .min(0)
  .max(99)
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);
const day = z
  .union([z.literal(0), z.literal(1)])
  .transform((value) => value === 1)
  .nullable()
  .catch(null);
const instant = number.int().min(0).max(8_640_000_000_000).nullable().catch(null);

const current = z.object({
  time: instant,
  temperature_2m: measurement,
  apparent_temperature: measurement,
  relative_humidity_2m: percent,
  weather_code: code,
  cloud_cover: percent,
  precipitation: nonnegative,
  wind_speed_10m: nonnegative,
  wind_direction_10m: number.min(0).max(360).nullable().catch(null),
  is_day: day,
});

const series = <T extends z.ZodTypeAny>(field: T) => z.array(field).catch([]);

const hourly = z.object({
  time: series(instant),
  temperature_2m: series(measurement),
  weather_code: series(code),
  precipitation_probability: series(percent),
  cloud_cover: series(percent),
  cloud_cover_low: series(percent),
  cloud_cover_mid: series(percent),
  cloud_cover_high: series(percent),
  visibility: series(nonnegative),
  relative_humidity_2m: series(percent),
  wind_speed_10m: series(nonnegative),
  is_day: series(day),
});

const daily = z.object({
  time: series(instant),
  weather_code: series(code),
  temperature_2m_max: series(measurement),
  temperature_2m_min: series(measurement),
  precipitation_probability_max: series(percent),
  sunrise: series(instant),
  sunset: series(instant),
});

const response = z.object({
  timezone: z.string().refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  }),
  utc_offset_seconds: number.int().min(-43_200).max(50_400),
  current: current.nullable().catch(null),
  hourly: hourly.nullable().catch(null),
  daily: daily.nullable().catch(null),
});

const fields = (schema: typeof current | typeof hourly | typeof daily) =>
  Object.keys(schema.shape)
    .filter((key) => key !== 'time')
    .join(',');

export function weatherSearchParams(latitude: number, longitude: number): URLSearchParams {
  return new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '10',
    current: fields(current),
    hourly: fields(hourly),
    daily: fields(daily),
  });
}

export function parseWeatherForecast(raw: unknown, fetchedAt: Date): WeatherForecast | null {
  const parsed = response.safeParse(raw);
  if (!parsed.success) return null;
  const { current, hourly, daily, timezone, utc_offset_seconds } = parsed.data;

  const measurements: CurrentWeather | null =
    current?.time != null &&
    [
      current.temperature_2m,
      current.apparent_temperature,
      current.relative_humidity_2m,
      current.weather_code,
      current.cloud_cover,
      current.precipitation,
      current.wind_speed_10m,
    ].some((value) => value !== null)
      ? {
          time: current.time,
          temperatureC: current.temperature_2m,
          feelsLikeC: current.apparent_temperature,
          humidityPercent: current.relative_humidity_2m,
          weatherCode: current.weather_code,
          cloudCoverPercent: current.cloud_cover,
          precipitationMm: current.precipitation,
          windSpeedKmh: current.wind_speed_10m,
          windDirectionDeg: current.wind_direction_10m,
          isDay: current.is_day,
        }
      : null;

  const hours = new Map<number, HourlyWeather>();
  hourly?.time.forEach((time, i) => {
    if (time === null || hours.has(time)) return;
    const temperatureC = hourly.temperature_2m[i] ?? null;
    const weatherCode = hourly.weather_code[i] ?? null;
    if (temperatureC === null && weatherCode === null) return;
    hours.set(time, {
      time,
      temperatureC,
      weatherCode,
      precipitationProbabilityPercent: hourly.precipitation_probability[i] ?? null,
      cloudCoverPercent: hourly.cloud_cover[i] ?? null,
      lowCloudCoverPercent: hourly.cloud_cover_low[i] ?? null,
      midCloudCoverPercent: hourly.cloud_cover_mid[i] ?? null,
      highCloudCoverPercent: hourly.cloud_cover_high[i] ?? null,
      visibilityMeters: hourly.visibility[i] ?? null,
      humidityPercent: hourly.relative_humidity_2m[i] ?? null,
      windSpeedKmh: hourly.wind_speed_10m[i] ?? null,
      isDay: hourly.is_day[i] ?? null,
    });
  });

  const days = new Map<string, DailyWeather>();
  daily?.time.forEach((time, i) => {
    if (time === null) return;
    // Open-Meteo's aggregation days use the fixed offset returned with the response.
    const localMidnight = new Date((time + utc_offset_seconds) * 1000);
    if (!Number.isFinite(localMidnight.getTime())) return;
    const date = localMidnight.toISOString().slice(0, 10);
    const weatherCode = daily.weather_code[i] ?? null;
    const highC = daily.temperature_2m_max[i] ?? null;
    const lowC = daily.temperature_2m_min[i] ?? null;
    if (days.has(date) || (weatherCode === null && highC === null && lowC === null)) return;
    days.set(date, {
      date,
      weatherCode,
      highC,
      lowC,
      precipitationProbabilityPercent: daily.precipitation_probability_max[i] ?? null,
      sunrise: daily.sunrise[i] ?? null,
      sunset: daily.sunset[i] ?? null,
    });
  });

  if (!measurements && hours.size === 0 && days.size === 0) return null;
  return {
    timeZone: timezone,
    fetchedAt: fetchedAt.toISOString(),
    current: measurements,
    hourly: [...hours.values()].sort((a, b) => a.time - b.time),
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
