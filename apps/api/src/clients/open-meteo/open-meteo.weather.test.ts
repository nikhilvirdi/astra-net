import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWeatherForecast } from './open-meteo.client.js';
import { parseWeatherForecast } from './open-meteo.weather.js';

const fetchedAt = new Date('2026-03-07T18:01:00Z');
const march7 = Date.parse('2026-03-07T05:00:00Z') / 1000;
const firstHour = march7 + 3600;
const sunrise = march7 + 6 * 3600;

const raw = {
  timezone: 'America/New_York',
  utc_offset_seconds: -18_000,
  current: {
    time: firstHour,
    temperature_2m: 0,
    weather_code: 2,
    is_day: 0,
    relative_humidity_2m: 101,
  },
  hourly: {
    time: [firstHour + 3600, 'bad timestamp', firstHour],
    temperature_2m: [12, 87],
    weather_code: [2, null, 3],
  },
  daily: {
    time: [march7, march7 + 86400, march7 + 172800],
    temperature_2m_max: [10, 12, 14],
    sunrise: [sunrise],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe('Open-Meteo weather forecast', () => {
  it('requests the documented forecast fields with location-aware Unix times', async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>().mockResolvedValue(Response.json(raw));
    vi.stubGlobal('fetch', fetch);
    expect(
      await fetchWeatherForecast({ latitude: 40.71, longitude: -74.01 }, fetchedAt),
    ).not.toBeNull();
    const url = new URL(fetch.mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      latitude: '40.71',
      longitude: '-74.01',
      timezone: 'auto',
      timeformat: 'unixtime',
      forecast_days: '10',
      current:
        'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m,is_day',
      hourly:
        'temperature_2m,weather_code,precipitation_probability,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,relative_humidity_2m,wind_speed_10m,is_day',
      daily:
        'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    });
  });

  it('validates each measurement and preserves timestamp alignment through partial rows', () => {
    const data = parseWeatherForecast(raw, fetchedAt);
    expect(data?.current).toMatchObject({ temperatureC: 0, isDay: false, humidityPercent: null });
    expect(data?.hourly.map((hour) => [hour.time, hour.temperatureC, hour.weatherCode])).toEqual([
      [firstHour, null, 3],
      [firstHour + 3600, 12, 2],
    ]);
    expect(data?.daily.map((day) => [day.date, day.highC, day.sunrise])).toEqual([
      ['2026-03-07', 10, sunrise],
      ['2026-03-08', 12, null],
      ['2026-03-09', 14, null],
    ]);
    expect(data?.fetchedAt).toBe(fetchedAt.toISOString());
  });

  it('allows a missing current block, and degrades unusable forecasts to unavailable', async () => {
    expect(parseWeatherForecast({ ...raw, current: undefined }, fetchedAt)?.current).toBeNull();
    expect(parseWeatherForecast({ ...raw, timezone: 'nowhere' }, fetchedAt)).toBeNull();
    expect(
      parseWeatherForecast({ ...raw, current: null, hourly: null, daily: null }, fetchedAt),
    ).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ error: true }, { status: 400 })),
    );
    expect(await fetchWeatherForecast({ latitude: 0, longitude: 0 }, fetchedAt)).toBeNull();
  });
});
