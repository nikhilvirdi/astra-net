import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { WeatherForecast, WeatherResponse } from '@astranet/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerWeatherRoute } from './weather.js';

function setup() {
  let now = new Date('2026-11-14T04:57:00Z');
  const rows = new Map<string, { value: unknown; expiresAt: Date }>();
  const cache = {
    findUnique: vi.fn(({ where }: { where: { key: string } }) =>
      Promise.resolve(rows.get(where.key) ?? null),
    ),
    upsert: vi.fn(({ create }: { create: { key: string; value: unknown; expiresAt: Date } }) =>
      Promise.resolve(rows.set(create.key, create)),
    ),
    delete: vi.fn(({ where }: { where: { key: string } }) =>
      Promise.resolve(rows.delete(where.key)),
    ),
  };
  const fetch = vi.fn((_coords, date: Date): Promise<WeatherForecast | null> =>
    Promise.resolve({
      timeZone: 'America/New_York',
      fetchedAt: date.toISOString(),
      current: null,
      hourly: [],
      daily: [],
    }),
  );
  const app = express();
  registerWeatherRoute(app, { cache } as unknown as PrismaClient, fetch, () => now);
  return {
    api: request(app),
    fetch,
    advance: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
  };
}

describe('GET /api/weather', () => {
  it('rejects missing, repeated, blank, and out-of-range coordinates', async () => {
    const { api, fetch } = setup();
    for (const query of ['', 'lat=&lon=0', 'lat=1&lat=2&lon=0', 'lat=91&lon=0', 'lat=0&lon=-181']) {
      expect((await api.get(`/api/weather?${query}`)).status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('coalesces same-location requests and fetches changed coordinates independently', async () => {
    const { api, fetch } = setup();
    const [first, repeated] = await Promise.all([
      api.get('/api/weather?lat=40.71001&lon=-74.01'),
      api.get('/api/weather?lat=40.71&lon=-74.01'),
    ]);
    expect(first.status).toBe(200);
    expect(repeated.body).toEqual(first.body);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith({ latitude: 40.71, longitude: -74.01 }, expect.any(Date));
    expect((await api.get('/api/weather?lat=0&lon=0')).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('expires a fresh forecast when local midnight rolls over', async () => {
    const { api, fetch, advance } = setup();
    const first = await api.get('/api/weather?lat=40.71&lon=-74.01');
    advance(2);
    expect((await api.get('/api/weather?lat=40.71&lon=-74.01')).body).toEqual(first.body);
    advance(2);
    const next = await api.get('/api/weather?lat=40.71&lon=-74.01');
    expect((next.body as WeatherResponse).forecast?.fetchedAt).not.toBe(
      (first.body as WeatherResponse).forecast?.fetchedAt,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('serves marked stale data after a failed refresh, then stops serving it after expiry', async () => {
    const { api, fetch, advance } = setup();
    const url = '/api/weather?lat=40.71&lon=-74.01';
    const first = await api.get(url);
    advance(11);
    fetch.mockResolvedValue(null);
    expect((await api.get(url)).body).toEqual({ ...first.body, status: 'stale' });
    expect((await api.get(url)).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    advance(170);
    const unavailable = await api.get(url);
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toEqual({
      source: 'Open-Meteo',
      status: 'unavailable',
      forecast: null,
    });
    expect((await api.get(url)).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
