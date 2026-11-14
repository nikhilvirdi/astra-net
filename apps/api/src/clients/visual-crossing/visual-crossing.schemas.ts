/**
 * Zod validation schemas for Visual Crossing Timeline Weather API responses.
 *
 * Documentation: https://www.visualcrossing.com/resources/documentation/weather-api/timeline-weather-api/
 */

import { z } from 'zod';

const numNullable = z.number().finite().nullable().optional();

export const VisualCrossingHourSchema = z.object({
  datetime: z.string(),
  datetimeEpoch: z.number().int(),
  temp: numNullable,
  feelslike: numNullable,
  humidity: numNullable,
  precip: numNullable,
  precipprob: numNullable,
  snow: numNullable,
  snowdepth: numNullable,
  windspeed: numNullable,
  winddir: numNullable,
  cloudcover: numNullable,
  visibility: numNullable,
  conditions: z.string().nullable().optional(),
  icon: z.string().nullable().optional(),
});

export const VisualCrossingDaySchema = z.object({
  datetime: z.string(),
  datetimeEpoch: z.number().int(),
  tempmax: numNullable,
  tempmin: numNullable,
  temp: numNullable,
  feelslike: numNullable,
  humidity: numNullable,
  precip: numNullable,
  precipprob: numNullable,
  windspeed: numNullable,
  winddir: numNullable,
  cloudcover: numNullable,
  visibility: numNullable,
  conditions: z.string().nullable().optional(),
  icon: z.string().nullable().optional(),
  sunrise: z.string().nullable().optional(),
  sunriseEpoch: z.number().int().nullable().optional(),
  sunset: z.string().nullable().optional(),
  sunsetEpoch: z.number().int().nullable().optional(),
  hours: z.array(VisualCrossingHourSchema).default([]),
});

export const VisualCrossingCurrentConditionsSchema = z.object({
  datetime: z.string().optional(),
  datetimeEpoch: z.number().int().optional(),
  temp: numNullable,
  feelslike: numNullable,
  humidity: numNullable,
  precip: numNullable,
  precipprob: numNullable,
  snow: numNullable,
  snowdepth: numNullable,
  windspeed: numNullable,
  winddir: numNullable,
  pressure: numNullable,
  visibility: numNullable,
  cloudcover: numNullable,
  conditions: z.string().nullable().optional(),
  icon: z.string().nullable().optional(),
  sunriseEpoch: z.number().int().nullable().optional(),
  sunsetEpoch: z.number().int().nullable().optional(),
});

export const VisualCrossingResponseSchema = z.object({
  latitude: z.number().finite().optional(),
  longitude: z.number().finite().optional(),
  resolvedAddress: z.string().optional(),
  timezone: z.string().refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  }),
  tzoffset: z.number().finite().optional(),
  queryCost: z.number().finite().optional(),
  currentConditions: VisualCrossingCurrentConditionsSchema.nullable().optional(),
  days: z.array(VisualCrossingDaySchema).default([]),
});

export type VisualCrossingHour = z.infer<typeof VisualCrossingHourSchema>;
export type VisualCrossingDay = z.infer<typeof VisualCrossingDaySchema>;
export type VisualCrossingCurrentConditions = z.infer<typeof VisualCrossingCurrentConditionsSchema>;
export type VisualCrossingResponse = z.infer<typeof VisualCrossingResponseSchema>;
