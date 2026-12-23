import type { BasesDropdownOption } from 'obsidian';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Config = { get(key: string): unknown };

/** Calendar and Timeline keep their original first day until one is chosen. */
export function firstDayOption(fallback: number): BasesDropdownOption {
  return {
    type: 'dropdown',
    displayName: 'First day of week',
    key: 'firstDay',
    default: DAYS[fallback].toLowerCase(),
    options: Object.fromEntries(DAYS.map((day) => [day.toLowerCase(), day])),
  };
}

export function firstDay(config: Config, fallback: number): number {
  const value = config.get('firstDay');
  const index = DAYS.findIndex((day) => day.toLowerCase() === value);
  return index < 0 ? fallback : index;
}

/** Days between a date and the start of its week. */
export function daysIntoWeek(date: Date, first: number): number {
  return (date.getDay() - first + 7) % 7;
}

export function weekdayLabels(first: number): string[] {
  return DAYS.map((_, i) => DAYS[(first + i) % 7].slice(0, 3));
}
