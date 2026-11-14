/**
 * Persistent atomic daily request quota manager for Open-Meteo Weather API.
 *
 * Implements strict free-tier cost/usage protection:
 * - Default 2,000 requests per UTC calendar day (Open-Meteo free allowance is 10,000).
 * - Configurable via OPEN_METEO_DAILY_REQUEST_LIMIT environment variable.
 * - Persisted in PostgreSQL (Prisma Cache table) so limits survive server restarts
 *   and synchronize across multiple application instances.
 * - Reserves capacity atomically before dispatching upstream requests.
 * - Fails closed if the database / quota counter is unavailable.
 */

import type { PrismaClient } from '@prisma/client';

export const DEFAULT_OPEN_METEO_DAILY_LIMIT = 2000;

export interface OpenMeteoQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  date: string;
}

export interface OpenMeteoQuotaReservationResult extends OpenMeteoQuotaStatus {
  allowed: boolean;
  reserved: number;
  reason?: 'limit_reached' | 'counter_unavailable';
}

export function getOpenMeteoDailyLimit(): number {
  const envVal = process.env.OPEN_METEO_DAILY_REQUEST_LIMIT;
  if (envVal) {
    const parsed = parseInt(envVal, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_OPEN_METEO_DAILY_LIMIT;
}

export function getUtcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getUtcMidnightReset(date: Date): string {
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0),
  );
  return next.toISOString();
}

export async function getOpenMeteoQuotaStatus(
  prisma: PrismaClient,
  now: Date,
  configuredLimit?: number,
): Promise<OpenMeteoQuotaStatus> {
  const limit = configuredLimit ?? getOpenMeteoDailyLimit();
  const dateStr = getUtcDayKey(now);
  const key = `open-meteo:quota:${dateStr}`;
  const resetAt = getUtcMidnightReset(now);

  try {
    const row = await prisma.cache.findUnique({ where: { key } });
    let used = 0;
    if (
      row &&
      typeof row.value === 'object' &&
      row.value !== null &&
      'used' in row.value &&
      typeof (row.value as { used: unknown }).used === 'number'
    ) {
      used = (row.value as { used: number }).used;
    }
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      resetAt,
      date: dateStr,
    };
  } catch {
    return {
      used: limit,
      limit,
      remaining: 0,
      resetAt,
      date: dateStr,
    };
  }
}

export async function reserveOpenMeteoQuota(
  prisma: PrismaClient,
  countToReserve: number,
  now: Date,
  configuredLimit?: number,
): Promise<OpenMeteoQuotaReservationResult> {
  const limit = configuredLimit ?? getOpenMeteoDailyLimit();
  const dateStr = getUtcDayKey(now);
  const key = `open-meteo:quota:${dateStr}`;
  const resetAt = getUtcMidnightReset(now);
  const expiry = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  try {
    const result = await prisma.$transaction(async (tx) => {
      let currentUsed = 0;

      if (typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === 'function') {
        try {
          const rawTx = tx as unknown as {
            $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
            $queryRaw: <T>(strings: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
          };
          const initJson = JSON.stringify({
            used: 0,
            limit,
            date: dateStr,
            updatedAt: now.toISOString(),
          });
          await rawTx.$executeRaw`
            INSERT INTO "Cache" ("key", "value", "expiresAt")
            VALUES (${key}, ${initJson}::jsonb, ${expiry})
            ON CONFLICT ("key") DO NOTHING
          `;

          const rows = await rawTx.$queryRaw<Array<{ value: { used?: number } }>>`
            SELECT "value" FROM "Cache"
            WHERE "key" = ${key}
            FOR UPDATE
          `;

          if (rows[0]?.value?.used !== undefined && typeof rows[0].value.used === 'number') {
            currentUsed = rows[0].value.used;
          }
        } catch {
          const existing = await tx.cache.findUnique({ where: { key } });
          if (
            existing &&
            typeof existing.value === 'object' &&
            existing.value !== null &&
            'used' in existing.value &&
            typeof (existing.value as { used: unknown }).used === 'number'
          ) {
            currentUsed = (existing.value as { used: number }).used;
          }
        }
      } else {
        const existing = await tx.cache.findUnique({ where: { key } });
        if (
          existing &&
          typeof existing.value === 'object' &&
          existing.value !== null &&
          'used' in existing.value &&
          typeof (existing.value as { used: unknown }).used === 'number'
        ) {
          currentUsed = (existing.value as { used: number }).used;
        }
      }

      if (currentUsed + countToReserve > limit) {
        return {
          allowed: false as const,
          used: currentUsed,
          limit,
          remaining: Math.max(0, limit - currentUsed),
          resetAt,
          date: dateStr,
          reserved: 0,
          reason: 'limit_reached' as const,
        };
      }

      const nextUsed = currentUsed + countToReserve;
      const updatedValue = {
        used: nextUsed,
        limit,
        date: dateStr,
        updatedAt: now.toISOString(),
      };

      await tx.cache.upsert({
        where: { key },
        create: { key, value: updatedValue, expiresAt: expiry },
        update: { value: updatedValue, expiresAt: expiry },
      });

      return {
        allowed: true as const,
        used: nextUsed,
        limit,
        remaining: Math.max(0, limit - nextUsed),
        resetAt,
        date: dateStr,
        reserved: countToReserve,
      };
    });

    return result;
  } catch (err) {
    console.warn(
      '[open-meteo] Daily quota counter unavailable — failing closed for safety:',
      err instanceof Error ? err.message : String(err),
    );
    return {
      allowed: false,
      used: limit,
      limit,
      remaining: 0,
      resetAt,
      date: dateStr,
      reserved: 0,
      reason: 'counter_unavailable',
    };
  }
}
