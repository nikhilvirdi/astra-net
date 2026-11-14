import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { weatherLocalDate, type WeatherForecast, type WeatherResponse } from '@astranet/shared';
import { z } from 'zod';
import { getCached, setCached } from '../cache/store.js';
import { fetchWeatherForecast } from '../clients/open-meteo/open-meteo.client.js';

const coordinate = z
  .string()
  .trim()
  .regex(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i)
  .pipe(z.coerce.number().finite());
const weatherQuery = z.object({
  lat: coordinate.pipe(z.number().min(-90).max(90)),
  lon: coordinate.pipe(z.number().min(-180).max(180)),
});

const FRESH_MS = 10 * 60_000;
const STALE_MS = 3 * 60 * 60_000;
const RETRY_MS = 60_000;

interface CacheEntry {
  forecast: WeatherForecast | null;
  retryAfter: number;
}

export function registerWeatherRoute(
  app: Express,
  prisma: PrismaClient,
  fetchForecast = fetchWeatherForecast,
  clock = () => new Date(),
): void {
  const inFlight = new Map<string, Promise<WeatherResponse>>();

  async function load(
    key: string,
    latitude: number,
    longitude: number,
    now: Date,
  ): Promise<WeatherResponse> {
    const source = 'Open-Meteo';
    const time = now.getTime();
    let cached: CacheEntry | null = null;
    try {
      cached = await getCached<CacheEntry>(prisma, key, now);
    } catch {
      console.warn('[weather] forecast cache read failed');
    }
    const previous = cached?.forecast ?? null;
    const fetched = previous ? Date.parse(previous.fetchedAt) : 0;
    if (
      previous &&
      time - fetched < FRESH_MS &&
      weatherLocalDate(time / 1000, previous.timeZone) ===
        weatherLocalDate(fetched / 1000, previous.timeZone)
    ) {
      return { source, status: 'fresh', forecast: previous };
    }
    const stale = time - fetched < STALE_MS ? previous : null;
    if (cached && cached.retryAfter > time) {
      return { source, status: stale ? 'stale' : 'unavailable', forecast: stale };
    }

    const fresh = await fetchForecast({ latitude, longitude }, now);
    const forecast = fresh ?? stale;
    const expiresAt = forecast ? Date.parse(forecast.fetchedAt) + STALE_MS : time + RETRY_MS;
    try {
      await setCached<CacheEntry>(
        prisma,
        key,
        { forecast, retryAfter: fresh ? 0 : time + RETRY_MS },
        new Date(expiresAt),
      );
    } catch {
      console.warn('[weather] forecast cache write failed');
    }
    return { source, status: fresh ? 'fresh' : stale ? 'stale' : 'unavailable', forecast };
  }

  app.get('/api/weather', async (req, res) => {
    const parsed = weatherQuery.safeParse(req.query);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'lat and lon query params are required and must be valid coordinates' });
      return;
    }

    const { lat, lon } = parsed.data;
    // About 11 m of latitude resolution. Use the same point for the cache and the upstream fetch.
    const latitude = Number(lat.toFixed(4)) + 0;
    const longitude = Number(lon.toFixed(4)) + 0;
    const key = `open-meteo:weather:v1:${latitude}:${longitude}`;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = load(key, latitude, longitude, clock()).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    const weather = await pending;
    res
      .set('Cache-Control', 'no-store')
      .status(weather.status === 'unavailable' ? 503 : 200)
      .json(weather);
  });
}
