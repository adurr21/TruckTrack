import type { Settlement, WeeklyBonus, WeeklyPayment } from "@/types/database";

export type PaySheetDay = {
  date: string;
  rows: Settlement[];
  bonuses: WeeklyBonus[];
  total: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tues", "Wed", "Thur", "Fri", "Sat"];
const DAY_MS = 24 * 60 * 60 * 1000;
const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export const formatUsd = (amount: number) =>
  USD_FORMATTER.format(Number(amount));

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

function sumAmounts(amounts: (number | null)[]) {
  const cents = amounts.reduce<number>(
    (total, amount) => total + Math.round(Number(amount ?? 0) * 100),
    0,
  );
  return cents / 100;
}

export function sumPay(rows: Pick<Settlement, "pay">[]) {
  return sumAmounts(rows.map((row) => row.pay));
}

/**
 * Groups rows and dated bonuses by date, oldest first, keeping the given order
 * within a day. Bonuses without a date belong to the week and are left out.
 */
export function groupByDay(
  rows: Settlement[],
  bonuses: WeeklyBonus[] = [],
): PaySheetDay[] {
  const days = new Map<string, Omit<PaySheetDay, "total">>();
  const getDay = (date: string) => {
    const day = days.get(date) ?? { date, rows: [], bonuses: [] };
    days.set(date, day);
    return day;
  };
  for (const row of rows) getDay(row.date).rows.push(row);
  for (const bonus of bonuses)
    if (bonus.bonus_date) getDay(bonus.bonus_date).bonuses.push(bonus);
  return Array.from(days.values(), (day) => ({
    ...day,
    total: calculatePaid(day.rows, day.bonuses),
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export function calculatePaid(
  rows: Pick<Settlement, "pay">[],
  bonuses: Pick<WeeklyBonus, "amount">[],
) {
  return sumAmounts([
    sumPay(rows),
    ...bonuses.map((bonus) => Number(bonus.amount)),
  ]);
}

/** True until the user confirms, and again if the week's total changes later. */
export function needsConfirmation(
  payment: Pick<WeeklyPayment, "calculated_amount"> | null,
  calculated: number,
) {
  return !payment || Number(payment.calculated_amount) !== calculated;
}

/** Pay usually arrives on the Friday after the week ends. */
export function getDefaultPaidDate(weekStart: string) {
  return addDays(weekStart, 11);
}

/** Reads a typed amount such as 382, 382.50 or $1,993; null when invalid. */
export function parseAmount(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/^\$\s*/, "");
  if (!/^(\d{1,8}|\d{1,2}(,\d{3}){1,2}|\d{3},\d{3})(\.\d{1,2})?$/.test(text))
    return null;
  return Number(text.replaceAll(",", ""));
}

/** Splits a total evenly to the cent; the first shares take leftover cents. */
export function splitAmount(total: number, count: number) {
  const cents = Math.round(total * 100);
  const share = Math.floor(cents / count);
  const leftover = cents % count;
  return Array.from(
    { length: count },
    (_, index) => (share + (index < leftover ? 1 : 0)) / 100,
  );
}
