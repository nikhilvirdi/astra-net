import { weatherLocalDate, type WeatherForecast } from '@astranet/shared';
import type { WeatherKind } from './weather-art';

const CONDITIONS: Record<number, [WeatherKind, string]> = {
  0: ['clear', 'Clear sky'],
  1: ['clear', 'Mostly clear'],
  2: ['partly', 'Partly cloudy'],
  3: ['cloud', 'Overcast'],
  45: ['mist', 'Fog'],
  48: ['mist', 'Rime fog'],
  51: ['drizzle', 'Light drizzle'],
  53: ['drizzle', 'Drizzle'],
  55: ['drizzle', 'Heavy drizzle'],
  56: ['sleet', 'Freezing drizzle'],
  57: ['sleet', 'Heavy freezing drizzle'],
  61: ['rain', 'Light rain'],
  63: ['rain', 'Rain'],
  65: ['rain', 'Heavy rain'],
  66: ['sleet', 'Freezing rain'],
  67: ['sleet', 'Heavy freezing rain'],
  71: ['snow', 'Light snow'],
  73: ['snow', 'Snow'],
  75: ['snow', 'Heavy snow'],
  77: ['snow', 'Snow grains'],
  80: ['rain', 'Light showers'],
  81: ['rain', 'Rain showers'],
  82: ['rain', 'Heavy showers'],
  85: ['snow', 'Snow showers'],
  86: ['snow', 'Heavy snow showers'],
  95: ['storm', 'Thunderstorm'],
  96: ['storm', 'Thunderstorm with hail'],
  97: ['storm', 'Heavy thunderstorm'],
  99: ['storm', 'Thunderstorm with heavy hail'],
};

export function weatherCondition(
  code: number | null,
  temperatureC: number | null,
  windKmh?: number | null,
): { kind: WeatherKind | null; label: string } {
  const mapped = code === null ? undefined : CONDITIONS[code];
  if (!mapped) return { kind: null, label: 'Condition unavailable' };
  const [kind, label] = mapped;
  // These thresholds choose illustrations and never replace precipitation or fog.
  if (kind === 'clear' || kind === 'partly' || kind === 'cloud') {
    if (windKmh != null && windKmh >= 40) return { kind: 'windy', label: `${label}, windy` };
    if (kind === 'clear' && temperatureC != null && temperatureC >= 35)
      return { kind: 'heat', label: `${label}, hot` };
  }
  return { kind, label };
}

const DAY_SECONDS = 24 * 3600;

export function weatherPeriods(forecast: WeatherForecast, now: number) {
  const today = weatherLocalDate(now, forecast.timeZone);
  const end = new Date(Date.parse(today) + 10 * DAY_SECONDS * 1000).toISOString().slice(0, 10);
  return {
    today,
    daily: forecast.daily.filter(({ date }) => date >= today && date < end).slice(0, 10),
    hourly: forecast.hourly
      .filter(({ time }) => time >= now && time < now + DAY_SECONDS)
      .slice(0, 24),
  };
}

export function weatherTime(time: number, timeZone: string, timeFormat: '12h' | '24h') {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: timeFormat === '12h' ? 'numeric' : '2-digit',
    minute: '2-digit',
    hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
  }).format(time * 1000);
}

export function sceneProgress(time: number, isDay: boolean | null, forecast: WeatherForecast) {
  if (isDay === null) return undefined;
  const date = weatherLocalDate(time, forecast.timeZone);
  const today = forecast.daily.find((day) => day.date === date);
  if (!today) return undefined;
  const start = isDay
    ? today.sunrise
    : forecast.daily
        .map((day) => day.sunset)
        .filter((sunset): sunset is number => sunset !== null && sunset <= time)
        .at(-1);
  const end = isDay
    ? today.sunset
    : forecast.daily.find((day) => day.sunrise !== null && day.sunrise > time)?.sunrise;
  if (start == null || end == null || time < start || time > end || end <= start) return undefined;
  return (time - start) / (end - start);
}
