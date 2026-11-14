import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DailyWeather, HourlyWeather, WeatherForecast } from '@astranet/shared';
import { describe, expect, it } from 'vitest';
import { Weather, WeatherTile } from './Weather';
import { weatherScene, WEATHER_SKIES } from './weather-art';
import { sceneProgress, weatherCondition, weatherPeriods, weatherTime } from './weather-display';

const unix = (value: string) => Date.parse(value) / 1000;
const utc = unix('2026-11-01T04:00Z');
const mornings = Array.from({ length: 11 }, (_, i): DailyWeather => ({
  date: `2026-11-${String(i + 1).padStart(2, '0')}`,
  weatherCode: i % 4,
  highC: i + 10,
  lowC: i,
  precipitationProbabilityPercent: i,
  sunrise: null,
  sunset: null,
}));
const hours = Array.from({ length: 50 }, (_, i): HourlyWeather => ({
  time: utc + i * 3600,
  temperatureC: i / 2,
  weatherCode: 0,
  isDay: false,
  precipitationProbabilityPercent: null,
  cloudCoverPercent: null,
  lowCloudCoverPercent: null,
  midCloudCoverPercent: null,
  highCloudCoverPercent: null,
  visibilityMeters: null,
  humidityPercent: null,
  windSpeedKmh: null,
}));
const forecast: WeatherForecast = {
  fetchedAt: new Date(utc * 1000).toISOString(),
  timeZone: 'America/New_York',
  current: null,
  daily: mornings,
  hourly: hours,
};

describe('weather presentation', () => {
  it.each([
    [0, 'clear'],
    [2, 'partly'],
    [3, 'cloud'],
    [45, 'mist'],
    [53, 'drizzle'],
    [66, 'sleet'],
    [82, 'rain'],
    [86, 'snow'],
    [97, 'storm'],
    [99, 'storm'],
    [42, null],
  ] as const)('maps code %s to %s', (code, kind) => {
    expect(weatherCondition(code, null).kind).toBe(kind);
  });

  it('uses wind and heat variants without obscuring hazardous conditions', () => {
    expect(weatherCondition(0, 37).kind).toBe('heat');
    expect(weatherCondition(2, 20, 45).kind).toBe('windy');
    expect(weatherCondition(95, 37, 45).kind).toBe('storm');
    expect(weatherCondition(null, 37, 45).kind).toBeNull();
  });

  it('keeps hourly order through a repeated local hour and chooses today in the observer time zone', () => {
    const now = unix('2026-11-01T04:30Z');
    const result = weatherPeriods(forecast, now);
    expect(result.today).toBe('2026-11-01');
    expect(result.daily).toEqual(mornings.slice(0, 10));
    expect(result.hourly).toEqual(hours.slice(1, 25));
    expect(
      result.hourly.slice(0, 3).map(({ time }) => weatherTime(time, forecast.timeZone, '24h')),
    ).toEqual(['01:00', '01:00', '02:00']);
    const following = weatherPeriods(forecast, unix('2026-11-02T05:00Z'));
    expect(following.today).toBe('2026-11-02');
    expect(following.daily[0]?.highC).toBe(11);
    expect(following.daily).toHaveLength(10);
  });

  it('shows only available forecast rows and preserves their dates and values', () => {
    const result = weatherPeriods(
      { ...forecast, daily: [mornings[2]!, mornings[4]!], hourly: hours.slice(0, 3) },
      utc,
    );
    expect(result.daily.map(({ date, highC }) => [date, highC])).toEqual([
      ['2026-11-03', 12],
      ['2026-11-05', 14],
    ]);
    expect(result.hourly).toHaveLength(3);
  });

  it('places sun and moon from the supplied daylight state and real sunrise/sunset', () => {
    const scene = {
      cols: 46,
      rows: 28,
      horizon: 21,
      sky: { ...WEATHER_SKIES.clear, moonPhase: 0.5 },
    };
    expect(weatherScene({ ...scene, isDay: false }).sun).toBe('');
    expect(weatherScene({ ...scene, isDay: false }).moon).not.toBe('');
    expect(weatherScene({ ...scene, isDay: null }).moon).toBe('');
    const day = { ...mornings[0]!, sunrise: utc + 8 * 3600, sunset: utc + 18 * 3600 };
    expect(sceneProgress(utc + 13 * 3600, true, { ...forecast, daily: [day] })).toBe(0.5);
  });

  it('renders a keyboard-focusable hourly strip and ten date-specific tiles', () => {
    const weather = renderToStaticMarkup(
      createElement(Weather, {
        place: 'Test observer',
        summary: 'Current model estimate',
        temperature: '10°C',
        condition: 'Clear sky',
        readout: 'Feels 8°C · 12 km/h',
        sky: WEATHER_SKIES.clear,
        isDay: true,
        animate: false,
        hours: hours.slice(0, 24).map((hour) => ({
          time: hour.time,
          label: weatherTime(hour.time, forecast.timeZone, '24h'),
          condition: 'Clear sky',
          temperature: `${hour.temperatureC}°C`,
          kind: 'clear' as const,
          isDay: false,
        })),
      }),
    );
    expect(weather).toContain('tabindex="0"');
    expect(weather.match(/<li /g)).toHaveLength(24);
    expect(weather).not.toMatch(/\bLive\b|The week|weather-week/);

    // Verify vertical order:
    // 1. Observer coordinates
    // 2. Pixel animation (Sky without text overlay)
    // 3. Current temperature, prominently displayed
    // 4. Weather condition, feels-like, wind speed
    // 5. Horizontally scrollable hourly forecast
    const placeIdx = weather.indexOf('class="mu-weather-place"');
    const skyIdx = weather.indexOf('class="mu-weather-sky"');
    const tempIdx = weather.indexOf('class="mu-weather-current-temp"');
    const metaIdx = weather.indexOf('class="mu-weather-current-meta"');
    const scrollIdx = weather.indexOf('class="mu-weather-scroll"');

    expect(placeIdx).toBeGreaterThan(-1);
    expect(skyIdx).toBeGreaterThan(placeIdx);
    expect(tempIdx).toBeGreaterThan(skyIdx);
    expect(metaIdx).toBeGreaterThan(tempIdx);
    expect(scrollIdx).toBeGreaterThan(metaIdx);

    // Verify sky has NO text overlaid inside it
    const skyEndIdx = weather.indexOf('</div>', skyIdx);
    const skyContent = weather.slice(skyIdx, skyEndIdx);
    expect(skyContent).not.toContain('10°C');
    expect(skyContent).not.toContain('Clear sky');

    // Verify temperature and meta content
    expect(weather).toContain('<div class="mu-weather-current-temp">10°C</div>');
    expect(weather).toContain('<span class="mu-weather-current-condition">Clear sky</span>');
    expect(weather).toContain(
      '<span class="mu-weather-current-readout">Feels 8°C · 12 km/h</span>',
    );
    const tiles = renderToStaticMarkup(
      createElement(
        'ol',
        {},
        mornings.slice(0, 10).map((day) =>
          createElement(WeatherTile, {
            key: day.date,
            date: day.date,
            label: day.date,
            condition: 'Clear sky',
            sky: WEATHER_SKIES.clear,
            isDay: true,
            animate: false,
            temperature: `${day.highC}°C`,
            low: `${day.lowC}°C`,
          }),
        ),
      ),
    );
    expect(tiles.match(/<li /g)).toHaveLength(10);
    for (const day of mornings.slice(0, 10)) {
      expect(tiles).toContain(
        `<time class="mu-weather-label mu-weather-date" dateTime="${day.date}">${day.date}</time>`,
      );
      expect(tiles).toContain(`>${day.highC}°C</span>`);
    }
  });
});
