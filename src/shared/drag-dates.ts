/** Calendar arithmetic preserves local dates across 23/25-hour DST days. */
export function calendarDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}
export function shiftDays(date: Date, days: number): Date {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
}

/** Read the local day from a property value that may also carry a time. */
export function parseDay(text: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(text.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}T00:00:00`);
  return isNaN(date.getTime()) ? null : date;
}

/** Move a stored date to another day without discarding its time. */
export function replaceDay(stored: unknown, date: Date): string {
  const time =
    typeof stored === 'string' ? /^\d{4}-\d{2}-\d{2}([T ].*)$/.exec(stored.trim()) : null;
  return dateKey(date) + (time?.[1] ?? '');
}

/** YAML date values use local calendar dates, never UTC timestamps. */
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
