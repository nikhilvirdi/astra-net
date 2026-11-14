import { describe, expect, it } from 'vitest';
import { weatherLocalDate } from './weather.js';

describe('weatherLocalDate', () => {
  it('formats unix timestamp into YYYY-MM-DD in UTC', () => {
    const timeSec = Date.parse('2026-11-14T12:00:00Z') / 1000;
    expect(weatherLocalDate(timeSec, 'UTC')).toBe('2026-11-14');
  });

  it('formats dates across different time zones at the exact same instant', () => {
    // 2026-11-14T01:30:00Z
    // In UTC: Nov 14
    // In America/New_York (UTC-5): Nov 13, 20:30
    // In Asia/Tokyo (UTC+9): Nov 14, 10:30
    // In Pacific/Auckland (UTC+13): Nov 14, 14:30
    // In Pacific/Honolulu (UTC-10): Nov 13, 15:30
    const timeSec = Date.parse('2026-11-14T01:30:00Z') / 1000;
    expect(weatherLocalDate(timeSec, 'UTC')).toBe('2026-11-14');
    expect(weatherLocalDate(timeSec, 'America/New_York')).toBe('2026-11-13');
    expect(weatherLocalDate(timeSec, 'Asia/Tokyo')).toBe('2026-11-14');
    expect(weatherLocalDate(timeSec, 'Pacific/Auckland')).toBe('2026-11-14');
    expect(weatherLocalDate(timeSec, 'Pacific/Honolulu')).toBe('2026-11-13');
  });

  it('handles year-end rollover across date lines', () => {
    // 2026-12-31T23:00:00Z
    // In UTC: 2026-12-31
    // In Asia/Tokyo (UTC+9): 2027-01-01
    // In America/Los_Angeles (UTC-8): 2026-12-31
    const newYearInstant = Date.parse('2026-12-31T23:00:00Z') / 1000;
    expect(weatherLocalDate(newYearInstant, 'UTC')).toBe('2026-12-31');
    expect(weatherLocalDate(newYearInstant, 'Asia/Tokyo')).toBe('2027-01-01');
    expect(weatherLocalDate(newYearInstant, 'America/Los_Angeles')).toBe('2026-12-31');
  });

  it('preserves two-digit zero-padding for months and days', () => {
    // Jan 5, 2026
    const jan5 = Date.parse('2026-01-05T08:00:00Z') / 1000;
    expect(weatherLocalDate(jan5, 'UTC')).toBe('2026-01-05');

    // Sept 9, 2026
    const sep9 = Date.parse('2026-09-09T08:00:00Z') / 1000;
    expect(weatherLocalDate(sep9, 'UTC')).toBe('2026-09-09');
  });

  it('handles leap day (Feb 29)', () => {
    const leapDay = Date.parse('2024-02-29T12:00:00Z') / 1000;
    expect(weatherLocalDate(leapDay, 'UTC')).toBe('2024-02-29');
  });

  it('handles day boundary transitions at midnight', () => {
    const midnight = Date.parse('2026-06-15T00:00:00Z') / 1000;
    expect(weatherLocalDate(midnight, 'UTC')).toBe('2026-06-15');

    const oneSecondBeforeMidnight = midnight - 1;
    expect(weatherLocalDate(oneSecondBeforeMidnight, 'UTC')).toBe('2026-06-14');
  });

  it('handles Unix epoch (1970-01-01)', () => {
    expect(weatherLocalDate(0, 'UTC')).toBe('1970-01-01');
  });
});
