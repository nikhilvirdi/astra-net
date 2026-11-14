/**
 * Pure mapping functions from Visual Crossing Timeline Weather API responses
 * to ASTRA-NET's WeatherForecast structure.
 *
 * Maps Visual Crossing conditions & icons to WMO condition codes (0–99)
 * consumed by the pixel-art weather illustrations (weather-display.ts).
 */

import type {
  CurrentWeather,
  DailyWeather,
  HourlyWeather,
  WeatherForecast,
} from '@astranet/shared';
import type { VisualCrossingResponse } from './visual-crossing.schemas.js';

/**
 * Determines whether a given moment is daytime.
 */
export function isDaytime(
  timeEpoch?: number | null,
  sunriseEpoch?: number | null,
  sunsetEpoch?: number | null,
  icon?: string | null,
): boolean | null {
  if (icon?.includes('-day')) return true;
  if (icon?.includes('-night')) return false;
  if (timeEpoch != null && sunriseEpoch != null && sunsetEpoch != null) {
    return timeEpoch >= sunriseEpoch && timeEpoch < sunsetEpoch;
  }
  return null;
}

/**
 * Maps Visual Crossing icon and condition strings to WMO condition codes (0–99).
 *
 * WMO code reference:
 *  0: Clear sky
 *  1: Mostly clear
 *  2: Partly cloudy
 *  3: Overcast
 * 45: Fog / Mist / Haze
 * 51–55: Drizzle
 * 56–57: Freezing drizzle
 * 61–65: Rain
 * 66–67: Freezing rain / Sleet
 * 71–75: Snow
 * 80–82: Showers
 * 85–86: Snow showers
 * 95–99: Thunderstorm
 */
export function mapVisualCrossingConditionToWmo(
  icon?: string | null,
  conditions?: string | null,
): number {
  const normIcon = (icon ?? '').toLowerCase();
  const normCond = (conditions ?? '').toLowerCase();

  // 1. Severe / Thunderstorm
  if (
    normCond.includes('thunderstorm with hail') ||
    normCond.includes('hail') ||
    normIcon.includes('hail')
  ) {
    return 96;
  }
  if (normCond.includes('heavy thunderstorm')) {
    return 97;
  }
  if (normIcon.includes('thunder') || normCond.includes('thunder')) {
    return 95;
  }

  // 2. Snow / Ice / Sleet
  if (
    normCond.includes('blizzard') ||
    normCond.includes('heavy snow') ||
    normCond.includes('blowing snow')
  ) {
    return 75;
  }
  if (normIcon.includes('snow-showers') || normCond.includes('snow showers')) {
    return 85;
  }
  if (normCond.includes('freezing rain') || normCond.includes('ice')) {
    return 66;
  }
  if (normCond.includes('freezing drizzle')) {
    return 56;
  }
  if (normCond.includes('light snow') || normCond.includes('flurries')) {
    return 71;
  }
  if (normIcon.includes('snow') || normCond.includes('snow')) {
    return 73;
  }

  // 3. Rain / Showers / Drizzle
  if (normCond.includes('heavy rain')) {
    return 65;
  }
  if (
    normIcon.includes('showers') ||
    normCond.includes('rain showers') ||
    normCond.includes('showers')
  ) {
    return 81;
  }
  if (normCond.includes('heavy drizzle')) {
    return 55;
  }
  if (normCond.includes('drizzle')) {
    return 53;
  }
  if (normCond.includes('light rain')) {
    return 61;
  }
  if (normIcon.includes('rain') || normCond.includes('rain')) {
    return 63;
  }

  // 4. Fog / Mist / Haze
  if (
    normIcon.includes('fog') ||
    normCond.includes('fog') ||
    normCond.includes('mist') ||
    normCond.includes('haze') ||
    normCond.includes('smoke')
  ) {
    return 45;
  }

  // 5. Cloudiness / Clear
  if (normIcon.includes('cloudy') && !normIcon.includes('partly')) {
    return 3;
  }
  if (normCond.includes('overcast')) {
    return 3;
  }
  if (
    normIcon.includes('partly-cloudy') ||
    normCond.includes('partially cloudy') ||
    normCond.includes('partly cloudy')
  ) {
    return 2;
  }
  if (normCond.includes('mostly clear') || normCond.includes('mostly sunny')) {
    return 1;
  }
  if (normIcon.includes('clear') || normCond.includes('clear') || normCond.includes('sunny')) {
    return 0;
  }

  // Default fallback based on cloud presence
  return 2;
}

/**
 * Transforms validated Visual Crossing Timeline response into ASTRA-NET's WeatherForecast.
 */
export function mapVisualCrossingResponseToForecast(
  data: VisualCrossingResponse,
  fetchedAtIso: string,
): WeatherForecast {
  const timeZone = data.timezone || 'UTC';
  const currentBlock = data.currentConditions;

  // Current weather
  let current: CurrentWeather | null = null;
  if (currentBlock) {
    const time = currentBlock.datetimeEpoch ?? Math.floor(Date.parse(fetchedAtIso) / 1000);
    const weatherCode = mapVisualCrossingConditionToWmo(currentBlock.icon, currentBlock.conditions);
    const isDay = isDaytime(
      time,
      currentBlock.sunriseEpoch,
      currentBlock.sunsetEpoch,
      currentBlock.icon,
    );

    current = {
      time,
      temperatureC: currentBlock.temp ?? null,
      feelsLikeC: currentBlock.feelslike ?? null,
      humidityPercent: currentBlock.humidity ?? null,
      weatherCode,
      cloudCoverPercent: currentBlock.cloudcover ?? null,
      precipitationMm: currentBlock.precip ?? null,
      windSpeedKmh: currentBlock.windspeed ?? null,
      windDirectionDeg: currentBlock.winddir ?? null,
      isDay,
    };
  }

  // Hourly weather (next 24 hours)
  const allHours: HourlyWeather[] = [];
  const fetchedEpoch = Math.floor(Date.parse(fetchedAtIso) / 1000);
  const hourHorizon = fetchedEpoch + 24 * 3600;

  for (const day of data.days) {
    for (const h of day.hours) {
      const time = h.datetimeEpoch;
      const weatherCode = mapVisualCrossingConditionToWmo(h.icon, h.conditions);
      const isDay = isDaytime(time, day.sunriseEpoch, day.sunsetEpoch, h.icon);
      const visibilityMeters = h.visibility != null ? Math.round(h.visibility * 1000) : null;

      allHours.push({
        time,
        temperatureC: h.temp ?? null,
        weatherCode,
        precipitationProbabilityPercent: h.precipprob ?? null,
        cloudCoverPercent: h.cloudcover ?? null,
        lowCloudCoverPercent: null,
        midCloudCoverPercent: null,
        highCloudCoverPercent: null,
        visibilityMeters,
        humidityPercent: h.humidity ?? null,
        windSpeedKmh: h.windspeed ?? null,
        isDay,
      });
    }
  }

  // Sort and filter for the upcoming 24 hours
  allHours.sort((a, b) => a.time - b.time);
  const relevantHours = allHours.filter(
    (h) => h.time >= fetchedEpoch - 3600 && h.time <= hourHorizon,
  );
  const hourly = (relevantHours.length >= 24 ? relevantHours : allHours).slice(0, 24);

  // Daily weather (10 days)
  const daily: DailyWeather[] = data.days.slice(0, 10).map((d) => {
    const weatherCode = mapVisualCrossingConditionToWmo(d.icon, d.conditions);
    return {
      date: d.datetime,
      weatherCode,
      highC: d.tempmax ?? null,
      lowC: d.tempmin ?? null,
      precipitationProbabilityPercent: d.precipprob ?? null,
      sunrise: d.sunriseEpoch ?? null,
      sunset: d.sunsetEpoch ?? null,
    };
  });

  return {
    timeZone,
    fetchedAt: fetchedAtIso,
    current,
    hourly,
    daily,
  };
}
