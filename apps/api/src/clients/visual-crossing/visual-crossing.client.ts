/**
 * Visual Crossing Timeline Weather API Client.
 *
 * Implements primary weather integration for ASTRA-NET:
 * - Current conditions, next 24 hourly forecasts, and 10 daily forecasts.
 * - Free-tier usage protection with persistent atomic daily record limits (default 500 records/day).
 * - Fast timeout (4,000 ms) and immediate fallback to Open-Meteo on failure.
 *
 * Documentation: https://www.visualcrossing.com/resources/documentation/weather-api/timeline-weather-api/
 */

import type { PrismaClient } from '@prisma/client';
import type { WeatherForecast } from '@astranet/shared';
import { VisualCrossingResponseSchema } from './visual-crossing.schemas.js';
import { mapVisualCrossingResponseToForecast } from './visual-crossing.mapper.js';
import {
  reserveVisualCrossingQuota,
  type VisualCrossingQuotaReservationResult,
  type VisualCrossingQuotaStatus,
} from './visual-crossing.quota.js';

export const VISUAL_CROSSING_BASE_URL =
  'https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline';

export interface FetchVisualCrossingWeatherParams {
  latitude: number;
  longitude: number;
}

export interface VisualCrossingClientDeps {
  apiKey?: string;
  prisma?: PrismaClient;
  fetchFn?: typeof fetch;
  dailyLimit?: number;
  timeoutMs?: number;
}

export interface VisualCrossingWeatherResult {
  forecast: WeatherForecast | null;
  quota?: VisualCrossingQuotaReservationResult | VisualCrossingQuotaStatus;
  error?: 'missing_api_key' | 'quota_exhausted' | 'upstream_error' | 'validation_error';
}

export async function fetchVisualCrossingWeather(
  params: FetchVisualCrossingWeatherParams,
  now: Date,
  deps: VisualCrossingClientDeps = {},
): Promise<VisualCrossingWeatherResult> {
  const apiKey = deps.apiKey ?? process.env.VISUAL_CROSSING_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    console.warn('[visual-crossing] VISUAL_CROSSING_API_KEY is not configured or blank.');
    return { forecast: null, error: 'missing_api_key' };
  }

  // Quota reservation (1 record unit for standard forecast query)
  let quotaReservation: VisualCrossingQuotaReservationResult | undefined;
  if (deps.prisma) {
    quotaReservation = await reserveVisualCrossingQuota(deps.prisma, 1, now, deps.dailyLimit);
    if (!quotaReservation.allowed) {
      console.warn(
        `[visual-crossing] Daily record budget exhausted (${quotaReservation.used}/${quotaReservation.limit}). Upstream call skipped.`,
      );
      return {
        forecast: null,
        quota: quotaReservation,
        error: 'quota_exhausted',
      };
    }
  }

  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const timeoutMs = deps.timeoutMs ?? 4000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const loc = `${params.latitude},${params.longitude}`;
  const url = new URL(`${VISUAL_CROSSING_BASE_URL}/${encodeURIComponent(loc)}/next10days`);
  url.searchParams.set('unitGroup', 'metric');
  url.searchParams.set('include', 'current,days,hours');
  url.searchParams.set('contentType', 'json');
  url.searchParams.set('key', apiKey);

  try {
    const response = await fetchFn(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      console.warn(
        `[visual-crossing] Upstream error: status=${response.status} (${response.statusText})`,
      );
      return {
        forecast: null,
        quota: quotaReservation,
        error: 'upstream_error',
      };
    }

    const data: unknown = await response.json();
    const parsed = VisualCrossingResponseSchema.safeParse(data);

    if (!parsed.success) {
      console.warn('[visual-crossing] Upstream payload validation failed:', parsed.error);
      return {
        forecast: null,
        quota: quotaReservation,
        error: 'validation_error',
      };
    }

    const forecast = mapVisualCrossingResponseToForecast(parsed.data, now.toISOString());
    return {
      forecast,
      quota: quotaReservation,
    };
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[visual-crossing] Request failed: ${msg}`);
    return {
      forecast: null,
      quota: quotaReservation,
      error: 'upstream_error',
    };
  }
}
