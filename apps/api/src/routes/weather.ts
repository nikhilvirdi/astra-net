/**
 * Weather Route: /api/weather
 *
 * Implements reliable dual-provider weather integration:
 * - Primary: Visual Crossing Timeline Weather API
 * - Automatic Fallback: Open-Meteo Forecast API
 *
 * Free-tier usage protection with persistent atomic daily quota tracking,
 * client rate limiting (60/min), in-flight request deduplication, and
 * location-aware caching.
 */

import type { Express, Request, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { weatherLocalDate, type WeatherForecast, type WeatherResponse } from '@astranet/shared';
import { z } from 'zod';
import { getCached, setCached } from '../cache/store.js';
import {
  fetchVisualCrossingWeather,
  getVisualCrossingQuotaStatus,
  type FetchVisualCrossingWeatherParams,
  type VisualCrossingWeatherResult,
} from '../clients/visual-crossing/index.js';
import {
  fetchWeatherForecast as fetchOpenMeteoForecast,
  getOpenMeteoQuotaStatus,
} from '../clients/open-meteo/index.js';

const coordinate = z
  .string()
  .trim()
  .regex(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i)
  .pipe(z.coerce.number().finite());

const weatherQuery = z.object({
  lat: coordinate.pipe(z.number().min(-90).max(90)),
  lon: coordinate.pipe(z.number().min(-180).max(180)),
});

export const FRESH_MS = 15 * 60_000; // 15 minutes fresh window
export const STALE_MS = 60 * 60_000; // 1 hour retention period
export const RETRY_MS = 60_000; // 1 minute backoff on total failure

interface CacheEntry {
  source: 'Visual Crossing' | 'Open-Meteo';
  forecast: WeatherForecast | null;
  retryAfter: number;
}

export type VisualCrossingFetchFn = (
  params: FetchVisualCrossingWeatherParams,
  now: Date,
  deps?: { prisma?: PrismaClient; apiKey?: string; dailyLimit?: number; fetchFn?: typeof fetch },
) => Promise<VisualCrossingWeatherResult>;

export type OpenMeteoFetchFn = (
  params: { latitude: number; longitude: number },
  now: Date,
  deps?: { prisma?: PrismaClient; dailyLimit?: number; fetchFn?: typeof fetch },
) => Promise<WeatherForecast | null>;

/** Simple in-memory sliding window client IP rate limiter (e.g. 60 requests per minute). */
export class ClientRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxPerWindow: number;
  private readonly windowMs: number;

  constructor(maxPerWindow = 60, windowMs = 60_000) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }

  isAllowed(ip: string, nowMs: number): boolean {
    const timestamps = this.hits.get(ip) ?? [];
    const threshold = nowMs - this.windowMs;
    const active = timestamps.filter((t) => t > threshold);

    if (active.length >= this.maxPerWindow) {
      this.hits.set(ip, active);
      return false;
    }

    active.push(nowMs);
    this.hits.set(ip, active);
    return true;
  }

  reset(): void {
    this.hits.clear();
  }
}

export function registerWeatherRoute(
  app: Express,
  prisma: PrismaClient,
  fetchPrimary: VisualCrossingFetchFn = fetchVisualCrossingWeather,
  fetchFallback: OpenMeteoFetchFn = fetchOpenMeteoForecast,
  clock: () => Date = () => new Date(),
  clientLimiter = new ClientRateLimiter(60, 60_000),
): void {
  const inFlight = new Map<string, Promise<WeatherResponse>>();

  async function load(
    key: string,
    latitude: number,
    longitude: number,
    now: Date,
  ): Promise<WeatherResponse> {
    const time = now.getTime();
    let cached: CacheEntry | null = null;

    try {
      cached = await getCached<CacheEntry>(prisma, key, now);
    } catch {
      console.warn('[weather] forecast cache read failed');
    }

    const previous = cached?.forecast ?? null;
    const previousSource = cached?.source ?? 'Visual Crossing';
    const fetched = previous ? Date.parse(previous.fetchedAt) : 0;

    // 1. Return fresh cached data if within freshness window and same local calendar day
    if (
      previous &&
      time - fetched < FRESH_MS &&
      weatherLocalDate(time / 1000, previous.timeZone) ===
        weatherLocalDate(fetched / 1000, previous.timeZone)
    ) {
      return { source: previousSource, status: 'fresh', forecast: previous };
    }

    const stale = previous && time - fetched < STALE_MS ? previous : null;

    // 2. If recent upstream failure is backing off, serve stale or unavailable
    if (cached && cached.retryAfter > time) {
      return {
        source: previousSource,
        status: stale ? 'stale' : 'unavailable',
        forecast: stale,
      };
    }

    // 3. Upstream dispatch with automatic fallback
    let fresh: WeatherForecast | null = null;
    let activeSource: 'Visual Crossing' | 'Open-Meteo' = 'Visual Crossing';

    // Step A: Attempt primary provider (Visual Crossing)
    try {
      const primaryResult = await fetchPrimary({ latitude, longitude }, now, { prisma });
      if (primaryResult.forecast) {
        fresh = primaryResult.forecast;
        activeSource = 'Visual Crossing';
      } else {
        console.warn(
          `[weather] Visual Crossing unavailable (${primaryResult.error ?? 'unknown'}), falling back to Open-Meteo`,
        );
      }
    } catch (err) {
      console.warn(
        '[weather] Visual Crossing threw unexpectedly, falling back to Open-Meteo:',
        err instanceof Error ? err.message : String(err),
      );
    }

    // Step B: Automatic fallback to Open-Meteo if Visual Crossing failed or is unconfigured/exhausted
    if (!fresh) {
      try {
        const fallbackResult = await fetchFallback({ latitude, longitude }, now, { prisma });
        if (fallbackResult) {
          fresh = fallbackResult;
          activeSource = 'Open-Meteo';
        } else {
          console.warn('[weather] Open-Meteo fallback also failed to produce a forecast');
        }
      } catch (err) {
        console.warn(
          '[weather] Open-Meteo fallback threw unexpectedly:',
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    const forecast = fresh ?? stale;
    const source = fresh ? activeSource : previousSource;

    // 4. Cache entry
    const expiresAt = forecast
      ? Math.min(Date.parse(forecast.fetchedAt) + STALE_MS, time + STALE_MS)
      : time + RETRY_MS;

    try {
      await setCached<CacheEntry>(
        prisma,
        key,
        { source, forecast, retryAfter: fresh ? 0 : time + RETRY_MS },
        new Date(expiresAt),
      );
    } catch {
      console.warn('[weather] forecast cache write failed');
    }

    const status = fresh ? 'fresh' : stale ? 'stale' : 'unavailable';
    return { source, status, forecast };
  }

  app.get('/api/weather', async (req: Request, res: Response) => {
    const now = clock();

    // 1. Client IP rate limiting
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!clientLimiter.isAllowed(clientIp, now.getTime())) {
      res.status(429).json({
        error: 'Too many weather requests. Please wait a moment before trying again.',
      });
      return;
    }

    // 2. Coordinate parsing and validation (no fallback for malformed requests!)
    const parsed = weatherQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'lat and lon query params are required and must be valid coordinates',
      });
      return;
    }

    const { lat, lon } = parsed.data;
    // ~11 m resolution to unify close points for cache & deduplication
    const latitude = Number(lat.toFixed(4)) + 0;
    const longitude = Number(lon.toFixed(4)) + 0;
    const key = `weather:v1:${latitude}:${longitude}`;

    // 3. Attach quota monitoring headers
    const [vcQuota, omQuota] = await Promise.all([
      getVisualCrossingQuotaStatus(prisma, now),
      getOpenMeteoQuotaStatus(prisma, now),
    ]);

    res.set({
      'X-Visual-Crossing-Daily-Limit': String(vcQuota.limit),
      'X-Visual-Crossing-Daily-Used': String(vcQuota.used),
      'X-Visual-Crossing-Daily-Remaining': String(vcQuota.remaining),
      'X-Open-Meteo-Daily-Limit': String(omQuota.limit),
      'X-Open-Meteo-Daily-Used': String(omQuota.used),
      'X-Open-Meteo-Daily-Remaining': String(omQuota.remaining),
      'Cache-Control': 'no-store',
    });

    // 4. In-flight request deduplication
    let pending = inFlight.get(key);
    if (!pending) {
      pending = load(key, latitude, longitude, now).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }

    const weather = await pending;

    // Attach provider name
    res.set('X-Weather-Provider', weather.source);

    // Update headers if quota changed during load
    const [updatedVc, updatedOm] = await Promise.all([
      getVisualCrossingQuotaStatus(prisma, now),
      getOpenMeteoQuotaStatus(prisma, now),
    ]);
    res.set({
      'X-Visual-Crossing-Daily-Used': String(updatedVc.used),
      'X-Visual-Crossing-Daily-Remaining': String(updatedVc.remaining),
      'X-Open-Meteo-Daily-Used': String(updatedOm.used),
      'X-Open-Meteo-Daily-Remaining': String(updatedOm.remaining),
    });

    res.status(weather.status === 'unavailable' ? 503 : 200).json(weather);
  });
}
