/**
 * Formats a JS Date into UTC standard SQL DATETIME(3) string: "YYYY-MM-DD HH:MM:SS.SSS".
 */
export function toSqlUtc(date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', '');
}

/**
 * Parses a SQL UTC datetime string ("YYYY-MM-DD HH:MM:SS" or ".SSS") or ISO string into a Date.
 */
export function parseSqlUtc(value: string | Date): Date {
  if (value instanceof Date) return value;
  const trimmed = value.trim();
  if (trimmed.includes('T') && (trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed))) {
    return new Date(trimmed);
  }
  return new Date(`${trimmed.replace(' ', 'T')}Z`);
}

/**
 * Converts a SQL UTC string to strict ISO 8601 UTC string ("YYYY-MM-DDTHH:MM:SS.SSSZ").
 */
export function toIsoUtc(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return parseSqlUtc(value).toISOString();
}

/**
 * Returns minutes since UTC midnight (0..1439) for a Date.
 */
export function getUtcMinuteOfDay(date: Date): number {
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

/**
 * Converts integer minute (0..1440) to "HH:MM" string.
 */
export function minutesToHHMM(minute: number): string {
  const hrs = Math.floor(minute / 60);
  const mins = minute % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Converts "HH:MM" (00:00..24:00) to integer minute (0..1440).
 */
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Returns UTC date string "YYYY-MM-DD".
 */
export function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns start of UTC day for a "YYYY-MM-DD" string.
 */
export function startOfUtcDay(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

/**
 * Adds minutes to a Date, returning a new Date.
 */
export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/**
 * Adds seconds to a Date, returning a new Date.
 */
export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1_000);
}

/**
 * Adds days to a Date, returning a new Date.
 */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}
