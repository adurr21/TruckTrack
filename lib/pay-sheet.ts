import type { Settlement } from "@/types/database";

export type PaySheetDay = {
  date: string;
  rows: Settlement[];
  total: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tues", "Wed", "Thur", "Fri", "Sat"];
const DAY_MS = 24 * 60 * 60 * 1000;

const toUtcDate = (date: string) => new Date(`${date}T00:00:00Z`);
const toIsoDate = (date: Date) => date.toISOString().slice(0, 10);

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = toUtcDate(value);
  return !Number.isNaN(date.getTime()) && toIsoDate(date) === value;
}

export function addDays(date: string, days: number) {
  return toIsoDate(new Date(toUtcDate(date).getTime() + days * DAY_MS));
}

/** Monday of the week that contains the date. */
export function getWeekStart(date: string) {
  return addDays(date, -((toUtcDate(date).getUTCDay() + 6) % 7));
}

/** ISO 8601 week number: weeks start on Monday, week 1 has January 4. */
export function getWeekNumber(date: string) {
  const monday = getWeekStart(date);
  const year = addDays(monday, 3).slice(0, 4);
  const firstMonday = getWeekStart(`${year}-01-04`);
  return (
    Math.round(
      (toUtcDate(monday).getTime() - toUtcDate(firstMonday).getTime()) /
        (7 * DAY_MS),
    ) + 1
  );
}

/** Runs start the evening before their date, so a Tuesday is "Mon - Tues". */
export function getShiftLabel(date: string) {
  const day = toUtcDate(date).getUTCDay();
  return `${WEEKDAYS[(day + 6) % 7]} - ${WEEKDAYS[day]}`;
}

export function formatShortDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "numeric",
    day: "numeric",
    year: "2-digit",
  }).format(toUtcDate(date));
}

export function sumPay(rows: Pick<Settlement, "pay">[]) {
  const cents = rows.reduce(
    (total, row) => total + Math.round(Number(row.pay ?? 0) * 100),
    0,
  );
  return cents / 100;
}

/** Groups rows by date, oldest first, keeping the given order within a day. */
export function groupByDay(rows: Settlement[]): PaySheetDay[] {
  const days = new Map<string, Settlement[]>();
  for (const row of rows) {
    const day = days.get(row.date);
    if (day) day.push(row);
    else days.set(row.date, [row]);
  }
  return Array.from(days, ([date, dayRows]) => ({
    date,
    rows: dayRows,
    total: sumPay(dayRows),
  })).sort((a, b) => a.date.localeCompare(b.date));
}
