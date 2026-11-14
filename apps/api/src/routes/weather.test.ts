import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { WeatherForecast, WeatherResponse } from '@astranet/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerWeatherRoute } from './weather.js';
import type { VisualCrossingWeatherResult } from '../clients/visual-crossing/index.js';

function makeMockForecast(tz: string, time: Date): WeatherForecast {
  return {
    timeZone: tz,
    fetchedAt: time.toISOString(),
    current: {
      time: Math.floor(time.getTime() / 1000),
      temperatureC: 15.0,
      feelsLikeC: 14.5,
      humidityPercent: 50,
      weatherCode: 0,
      cloudCoverPercent: 10,
      precipitationMm: 0,
      windSpeedKmh: 10,
      windDirectionDeg: 180,
      isDay: true,
    },
    hourly: Array.from({ length: 24 }, (_, i) => ({
      time: Math.floor(time.getTime() / 1000) + i * 3600,
      temperatureC: 15 - (i % 3),
      weatherCode: 0,
      precipitationProbabilityPercent: 0,
      cloudCoverPercent: 10,
      lowCloudCoverPercent: null,
      midCloudCoverPercent: null,
      highCloudCoverPercent: null,
      visibilityMeters: 10000,
      humidityPercent: 50,
      windSpeedKmh: 10,
      isDay: true,
    })),
    daily: Array.from({ length: 10 }, (_, i) => ({
      date: `2026-11-${String(14 + i).padStart(2, '0')}`,
      weatherCode: 0,
      highC: 18,
      lowC: 8,
      precipitationProbabilityPercent: 0,
      sunrise: Math.floor(time.getTime() / 1000) + 3600,
      sunset: Math.floor(time.getTime() / 1000) + 36000,
    })),
  };
}

function setup(initialIso = '2026-11-14T12:00:00Z', clientLimit = 60) {
  let now = new Date(initialIso);
  const rows = new Map<string, { value: unknown; expiresAt: Date }>();

  const cache = {
    findUnique: vi.fn(({ where }: { where: { key: string } }) =>
      Promise.resolve(rows.get(where.key) ?? null),
    ),
    upsert: vi.fn(
      ({
        create,
        update,
      }: {
        create: { key: string; value: unknown; expiresAt: Date };
        update?: { value: unknown; expiresAt: Date };
      }) => {
        const val = update ? update : create;
        rows.set(create.key, val);
        return Promise.resolve(val);
      },
    ),
    delete: vi.fn(({ where }: { where: { key: string } }) =>
      Promise.resolve(rows.delete(where.key)),
    ),
  };

  const prisma = {
    cache,
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
  } as unknown as PrismaClient;

  const mockVcFetch = vi.fn((_coords, date: Date): Promise<VisualCrossingWeatherResult> => {
    return Promise.resolve({
      forecast: makeMockForecast('America/New_York', date),
    });
  });

  const mockOmFetch = vi.fn((_coords, date: Date): Promise<WeatherForecast | null> => {
    return Promise.resolve(makeMockForecast('America/New_York', date));
  });

  const app = express();
  const limiter = new (class {
    private count = 0;
    isAllowed(): boolean {
      this.count++;
      return this.count <= clientLimit;
    }
    reset(): void {
      this.count = 0;
    }
  })() as unknown as Parameters<typeof registerWeatherRoute>[5];

  registerWeatherRoute(app, prisma, mockVcFetch, mockOmFetch, () => now, limiter);

  return {
    api: request(app),
    mockVcFetch,
    mockOmFetch,
    prisma,
    rows,
    advance: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
  };
}

describe('GET /api/weather (Dual-Provider Integration)', () => {
  it('rejects missing, blank, and out-of-range coordinates with 400 without falling back', async () => {
    const { api, mockVcFetch, mockOmFetch } = setup();

    const bad1 = await api.get('/api/weather');
    expect(bad1.status).toBe(400);

    const bad2 = await api.get('/api/weather?lat=91&lon=0');
    expect(bad2.status).toBe(400);

    const bad3 = await api.get('/api/weather?lat=0&lon=181');
    expect(bad3.status).toBe(400);

    const bad4 = await api.get('/api/weather?lat=abc&lon=0');
    expect(bad4.status).toBe(400);

    // Upstream was never called for bad client requests!
    expect(mockVcFetch).not.toHaveBeenCalled();
    expect(mockOmFetch).not.toHaveBeenCalled();
  });

  it('serves Visual Crossing weather when primary provider succeeds', async () => {
    const { api, mockVcFetch, mockOmFetch } = setup();

    const res = await api.get('/api/weather?lat=40.7128&lon=-74.0060');
    expect(res.status).toBe(200);

    const body = res.body as WeatherResponse;
    expect(body.source).toBe('Visual Crossing');
    expect(body.status).toBe('fresh');
    expect(body.forecast).not.toBeNull();
    expect(body.forecast?.current?.temperatureC).toBe(15);
    expect(body.forecast?.daily).toHaveLength(10);
    expect(body.forecast?.hourly).toHaveLength(24);

    expect(mockVcFetch).toHaveBeenCalledTimes(1);
    expect(mockOmFetch).not.toHaveBeenCalled(); // Open-Meteo not needed!
    expect(res.headers['x-weather-provider']).toBe('Visual Crossing');
  });

  it('automatically falls back to Open-Meteo when Visual Crossing returns 429 rate limit', async () => {
    const { api, mockVcFetch, mockOmFetch } = setup();

    mockVcFetch.mockResolvedValueOnce({
      forecast: null,
      error: 'upstream_error',
    });

    const res = await api.get('/api/weather?lat=35.6762&lon=139.6503');
    expect(res.status).toBe(200);

    const body = res.body as WeatherResponse;
    expect(body.source).toBe('Open-Meteo'); // Fallback succeeded!
    expect(body.status).toBe('fresh');
    expect(body.forecast).not.toBeNull();

    expect(mockVcFetch).toHaveBeenCalledTimes(1);
    expect(mockOmFetch).toHaveBeenCalledTimes(1);
    expect(res.headers['x-weather-provider']).toBe('Open-Meteo');
  });

  it('automatically falls back to Open-Meteo when Visual Crossing credentials are missing or exhausted', async () => {
    const { api, mockVcFetch, mockOmFetch } = setup();

    mockVcFetch.mockResolvedValueOnce({
      forecast: null,
      error: 'missing_api_key',
    });

    const res = await api.get('/api/weather?lat=51.5074&lon=-0.1278');
    expect(res.status).toBe(200);

    const body = res.body as WeatherResponse;
    expect(body.source).toBe('Open-Meteo');
    expect(body.status).toBe('fresh');
    expect(mockOmFetch).toHaveBeenCalledTimes(1);
  });

  it('serves fresh cached data on repeat requests for identical coordinates', async () => {
    const { api, mockVcFetch, advance } = setup();

    // Call 1: fetches from Visual Crossing
    const res1 = await api.get('/api/weather?lat=40.7128&lon=-74.0060');
    expect(res1.status).toBe(200);
    expect(mockVcFetch).toHaveBeenCalledTimes(1);

    // Call 2: after 5 minutes, same coordinates -> cache hit!
    advance(5);
    const res2 = await api.get('/api/weather?lat=40.7128&lon=-74.0060');
    expect(res2.status).toBe(200);
    expect((res2.body as WeatherResponse).status).toBe('fresh');
    expect(mockVcFetch).toHaveBeenCalledTimes(1); // no additional upstream fetch!
  });

  it('isolates cache by coordinates (different locations trigger separate calls)', async () => {
    const { api, mockVcFetch } = setup();

    await api.get('/api/weather?lat=40.7128&lon=-74.0060'); // NYC
    await api.get('/api/weather?lat=34.0522&lon=-118.2437'); // LA

    expect(mockVcFetch).toHaveBeenCalledTimes(2);
  });

  it('deduplicates simultaneous in-flight requests for identical coordinates', async () => {
    const { api, mockVcFetch } = setup();

    // Fire 3 simultaneous requests
    const [r1, r2, r3] = await Promise.all([
      api.get('/api/weather?lat=40.7128&lon=-74.0060'),
      api.get('/api/weather?lat=40.7128&lon=-74.0060'),
      api.get('/api/weather?lat=40.7128&lon=-74.0060'),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(200);
    expect(mockVcFetch).toHaveBeenCalledTimes(1); // Deduplicated to 1 call!
  });

  it('returns 503 unavailable when both Visual Crossing and Open-Meteo fail', async () => {
    const { api, mockVcFetch, mockOmFetch } = setup();

    mockVcFetch.mockResolvedValueOnce({ forecast: null, error: 'upstream_error' });
    mockOmFetch.mockResolvedValueOnce(null);

    const res = await api.get('/api/weather?lat=40.7128&lon=-74.0060');
    expect(res.status).toBe(503);

    const body = res.body as WeatherResponse;
    expect(body.status).toBe('unavailable');
    expect(body.forecast).toBeNull();
  });

  it('serves stale forecast when both providers fail if within retention window', async () => {
    const { api, mockVcFetch, mockOmFetch, advance } = setup();

    // Initial successful fetch
    await api.get('/api/weather?lat=40.7128&lon=-74.0060');

    // Advance 20 minutes (past fresh window of 15m, but within stale window of 60m)
    advance(20);

    // Both providers fail
    mockVcFetch.mockResolvedValueOnce({ forecast: null, error: 'upstream_error' });
    mockOmFetch.mockResolvedValueOnce(null);

    const res = await api.get('/api/weather?lat=40.7128&lon=-74.0060');
    expect(res.status).toBe(200);

    const body = res.body as WeatherResponse;
    expect(body.status).toBe('stale');
    expect(body.forecast).not.toBeNull();
  });

  it('enforces client rate limiter (returns 429 when client IP exceeds limit)', async () => {
    const { api } = setup('2026-11-14T12:00:00Z', 3); // limit: 3 requests

    await api.get('/api/weather?lat=40.7128&lon=-74.0060'); // 1
    await api.get('/api/weather?lat=40.7128&lon=-74.0060'); // 2
    await api.get('/api/weather?lat=40.7128&lon=-74.0060'); // 3

    const blocked = await api.get('/api/weather?lat=40.7128&lon=-74.0060'); // 4
    expect(blocked.status).toBe(429);
    expect((blocked.body as { error: string }).error).toContain('Too many weather requests');
  });
});
