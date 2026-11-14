import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  fetchVisualCrossingWeather,
  mapVisualCrossingConditionToWmo,
  reserveVisualCrossingQuota,
  getVisualCrossingQuotaStatus,
} from './index.js';

// Realistic Visual Crossing mock payload for Tokyo
const mockTokyo = {
  latitude: 35.6762,
  longitude: 139.6503,
  resolvedAddress: 'Tokyo, Japan',
  timezone: 'Asia/Tokyo',
  tzoffset: 9,
  queryCost: 1,
  currentConditions: {
    datetime: '15:00:00',
    datetimeEpoch: 1794643200,
    temp: 16.5,
    feelslike: 15.8,
    humidity: 48,
    precip: 0.0,
    precipprob: 0,
    snow: 0,
    snowdepth: 0,
    windspeed: 12.0,
    winddir: 180,
    pressure: 1015.2,
    visibility: 10.0,
    cloudcover: 5,
    conditions: 'Clear',
    icon: 'clear-day',
    sunriseEpoch: 1794611700,
    sunsetEpoch: 1794649500,
  },
  days: Array.from({ length: 10 }, (_, i) => ({
    datetime: `2026-11-${String(14 + i).padStart(2, '0')}`,
    datetimeEpoch: 1794611700 + i * 86400,
    tempmax: 18 - i * 0.5,
    tempmin: 9 - i * 0.5,
    temp: 14 - i * 0.5,
    feelslike: 13 - i * 0.5,
    humidity: 50 + i,
    precip: i === 2 ? 5.2 : 0,
    precipprob: i === 2 ? 80 : 10,
    windspeed: 15 + i,
    conditions: i === 2 ? 'Rain, Overcast' : i === 5 ? 'Thunderstorm' : 'Partly Cloudy',
    icon: i === 2 ? 'rain' : i === 5 ? 'thunder-rain' : 'partly-cloudy-day',
    sunriseEpoch: 1794611700 + i * 86400,
    sunsetEpoch: 1794649500 + i * 86400,
    hours: Array.from({ length: 24 }, (_, h) => ({
      datetime: `${String(h).padStart(2, '0')}:00:00`,
      datetimeEpoch: 1794589200 + i * 86400 + h * 3600,
      temp: 16 - (h % 5),
      feelslike: 15 - (h % 5),
      humidity: 50 + h,
      precip: 0,
      precipprob: 5,
      windspeed: 10 + h,
      winddir: 180,
      cloudcover: h * 4,
      visibility: 10.0,
      conditions: h > 12 ? 'Mostly Cloudy' : 'Clear',
      icon: h > 12 ? 'cloudy' : 'clear-day',
    })),
  })),
};

const NOW = new Date('2026-11-14T06:00:00Z');
const FAKE_KEY = 'test-visual-crossing-key';

function createMockPrisma() {
  const store = new Map<string, unknown>();
  const prisma = {
    cache: {
      findUnique: vi.fn(({ where }: { where: { key: string } }) =>
        Promise.resolve(store.has(where.key) ? { value: store.get(where.key) } : null),
      ),
      upsert: vi.fn(
        ({
          create,
          update,
        }: {
          create: { key: string; value: unknown };
          update: { value: unknown };
        }) => {
          store.set(create.key, update?.value ?? create.value);
          return Promise.resolve({ value: store.get(create.key) });
        },
      ),
    },
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
  } as unknown as PrismaClient;

  return { prisma, store };
}

describe('Visual Crossing Weather API Client', () => {
  describe('Condition Code Mapping to WMO', () => {
    it('accurately maps thunderstorms and severe weather', () => {
      expect(mapVisualCrossingConditionToWmo('thunder-rain', 'Thunderstorm, Rain')).toBe(95);
      expect(mapVisualCrossingConditionToWmo('thunder-showers-day', 'Thunderstorm with hail')).toBe(
        96,
      );
      expect(mapVisualCrossingConditionToWmo(null, 'Heavy Thunderstorm')).toBe(97);
    });

    it('accurately maps snow and frozen precipitation', () => {
      expect(mapVisualCrossingConditionToWmo('snow', 'Blizzard')).toBe(75);
      expect(mapVisualCrossingConditionToWmo('snow-showers-day', 'Snow Showers')).toBe(85);
      expect(mapVisualCrossingConditionToWmo(null, 'Light Snow')).toBe(71);
      expect(mapVisualCrossingConditionToWmo('snow', 'Snow')).toBe(73);
      expect(mapVisualCrossingConditionToWmo(null, 'Freezing Rain')).toBe(66);
      expect(mapVisualCrossingConditionToWmo(null, 'Freezing Drizzle')).toBe(56);
    });

    it('accurately maps rain, drizzle, and showers', () => {
      expect(mapVisualCrossingConditionToWmo(null, 'Heavy Rain')).toBe(65);
      expect(mapVisualCrossingConditionToWmo('showers-day', 'Rain Showers')).toBe(81);
      expect(mapVisualCrossingConditionToWmo('rain', 'Rain')).toBe(63);
      expect(mapVisualCrossingConditionToWmo(null, 'Light Rain')).toBe(61);
      expect(mapVisualCrossingConditionToWmo(null, 'Drizzle')).toBe(53);
    });

    it('accurately maps fog, clouds, and clear skies', () => {
      expect(mapVisualCrossingConditionToWmo('fog', 'Fog')).toBe(45);
      expect(mapVisualCrossingConditionToWmo('cloudy', 'Overcast')).toBe(3);
      expect(mapVisualCrossingConditionToWmo('partly-cloudy-day', 'Partially cloudy')).toBe(2);
      expect(mapVisualCrossingConditionToWmo(null, 'Mostly Clear')).toBe(1);
      expect(mapVisualCrossingConditionToWmo('clear-day', 'Clear')).toBe(0);
    });
  });

  describe('Forecast Normalization', () => {
    it('normalizes Visual Crossing Tokyo payload into ASTRA-NET WeatherForecast', async () => {
      const mockFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockTokyo), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const { prisma } = createMockPrisma();

      const result = await fetchVisualCrossingWeather(
        { latitude: 35.6762, longitude: 139.6503 },
        NOW,
        {
          apiKey: FAKE_KEY,
          prisma,
          fetchFn: mockFetch as unknown as typeof fetch,
        },
      );

      expect(result.error).toBeUndefined();
      expect(result.forecast).not.toBeNull();
      const forecast = result.forecast!;

      expect(forecast.timeZone).toBe('Asia/Tokyo');
      expect(forecast.current?.temperatureC).toBe(16.5);
      expect(forecast.current?.feelsLikeC).toBe(15.8);
      expect(forecast.current?.humidityPercent).toBe(48);
      expect(forecast.current?.weatherCode).toBe(0); // clear-day -> 0
      expect(forecast.current?.isDay).toBe(true);

      // Hourly items
      expect(forecast.hourly).toHaveLength(24);
      expect(forecast.hourly[0]?.visibilityMeters).toBe(10000); // 10 km -> 10,000 m

      // Daily items
      expect(forecast.daily).toHaveLength(10);
      expect(forecast.daily[0]?.highC).toBe(18);
      expect(forecast.daily[0]?.lowC).toBe(9);
      expect(forecast.daily[2]?.weatherCode).toBe(63); // Rain -> 63
      expect(forecast.daily[5]?.weatherCode).toBe(95); // Thunderstorm -> 95

      // Quota deducted 1 unit
      expect(result.quota?.used).toBe(1);
    });

    it('returns missing_api_key when API key is unset without throwing', async () => {
      const { prisma } = createMockPrisma();
      const result = await fetchVisualCrossingWeather({ latitude: 0, longitude: 0 }, NOW, {
        apiKey: '',
        prisma,
      });
      expect(result.error).toBe('missing_api_key');
      expect(result.forecast).toBeNull();
    });

    it('handles upstream errors (e.g. 429, 500, network error) gracefully without throwing', async () => {
      const mockFetch = vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ message: 'Rate limit exceeded' }), { status: 429 }),
        );

      const { prisma } = createMockPrisma();

      const result = await fetchVisualCrossingWeather(
        { latitude: 35.6762, longitude: 139.6503 },
        NOW,
        {
          apiKey: FAKE_KEY,
          prisma,
          fetchFn: mockFetch as unknown as typeof fetch,
        },
      );

      expect(result.error).toBe('upstream_error');
      expect(result.forecast).toBeNull();
    });
  });

  describe('Free-Tier Quota & Cost Protection', () => {
    it('stops making upstream calls immediately when daily limit is reached (dispatches 0 requests)', async () => {
      const { prisma, store } = createMockPrisma();
      store.set('visual-crossing:quota:2026-11-14', { used: 500, limit: 500 });

      const mockFetch = vi.fn();

      const result = await fetchVisualCrossingWeather(
        { latitude: 35.6762, longitude: 139.6503 },
        NOW,
        {
          apiKey: FAKE_KEY,
          prisma,
          fetchFn: mockFetch as unknown as typeof fetch,
        },
      );

      expect(result.error).toBe('quota_exhausted');
      expect(result.forecast).toBeNull();
      expect(mockFetch).not.toHaveBeenCalled(); // 0 upstream requests!
    });

    it('persists counter across server restart simulations and resets at UTC midnight', async () => {
      const { prisma, store } = createMockPrisma();

      await reserveVisualCrossingQuota(prisma, 5, NOW, 500);
      expect((store.get('visual-crossing:quota:2026-11-14') as { used: number }).used).toBe(5);

      const statusAfter = await getVisualCrossingQuotaStatus(prisma, NOW, 500);
      expect(statusAfter.used).toBe(5);
      expect(statusAfter.remaining).toBe(495);

      const NEXT_DAY = new Date('2026-11-15T00:05:00Z');
      const statusNextDay = await getVisualCrossingQuotaStatus(prisma, NEXT_DAY, 500);
      expect(statusNextDay.used).toBe(0);
      expect(statusNextDay.remaining).toBe(500);
    });
  });
});
