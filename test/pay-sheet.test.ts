import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PaySheetTable from "@/components/pay-sheet-table";
import {
  addDays,
  calculatePaid,
  getDefaultPaidDate,
  getShiftLabel,
  getWeekNumber,
  getWeekStart,
  groupByDay,
  isValidDate,
  needsConfirmation,
  parseAmount,
  splitAmount,
  sumPay,
} from "@/lib/pay-sheet";
import type { Settlement } from "@/types/database";

const row = (
  sheet_id: string,
  date: string,
  pay: number | null,
): Settlement => ({
  sheet_id,
  user_id: "u",
  date,
  truck_num: "PT6447",
  dollie_num: "DO5541",
  to: "Gastonia, NC",
  from: "KES",
  pro_no: "AS5767191",
  trailer_num: "OA10918",
  paysheet_num: "6176537",
  pay,
  created_at: "",
});

describe("pay sheet weeks", () => {
  it("runs Monday to Sunday", () => {
    expect(getWeekStart("2026-11-30")).toBe("2026-11-30");
    expect(getWeekStart("2026-12-05")).toBe("2026-11-30");
    expect(getWeekStart("2026-12-06")).toBe("2026-11-30");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
  });

  it("numbers weeks across a year boundary", () => {
    expect(getWeekNumber("2026-12-01")).toBe(49);
    expect(getWeekNumber("2025-12-29")).toBe(1);
    expect(getWeekNumber("2027-01-01")).toBe(53);
    expect(getWeekNumber("2027-01-04")).toBe(1);
  });

  it("labels a date with the night it covers", () => {
    expect(getShiftLabel("2026-12-01")).toBe("Mon - Tues");
    expect(getShiftLabel("2026-12-05")).toBe("Fri - Sat");
    expect(getShiftLabel("2026-12-06")).toBe("Sat - Sun");
  });

  it("rejects dates that do not exist", () => {
    expect(isValidDate("2026-12-01")).toBe(true);
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-13-01")).toBe(false);
    expect(isValidDate("nope")).toBe(false);
    expect(isValidDate(undefined)).toBe(false);
  });
});

describe("pay sheet totals", () => {
  const rows = [
    row("c", "2026-12-02", 465),
    row("a", "2026-12-01", 0),
    row("b", "2026-12-01", 382),
  ];

  it("groups by day in date order and totals each day", () => {
    const days = groupByDay(rows);
    expect(days.map((day) => [day.date, day.total])).toEqual([
      ["2026-12-01", 382],
      ["2026-12-02", 465],
    ]);
    expect(days[0].rows.map((entry) => entry.sheet_id)).toEqual(["a", "b"]);
  });

  it("adds cents exactly", () => {
    expect(sumPay([{ pay: 0.1 }, { pay: 0.2 }])).toBe(0.3);
  });

  it("shows the date once per day and leaves zero pay blank", () => {
    const html = renderToStaticMarkup(
      createElement(PaySheetTable, { weekStart: "2026-11-30", rows }),
    );
    expect(html.match(/12\/1\/26/g)).toHaveLength(1);
    expect(html).not.toContain("$0.00");
    expect(html).toContain("Week 49 Totals");
    expect(html).toContain("$847.00");
  });

  it("leaves missing pay blank and out of the totals", () => {
    const html = renderToStaticMarkup(
      createElement(PaySheetTable, {
        weekStart: "2026-11-30",
        rows: [row("a", "2026-12-01", 100), row("b", "2026-12-01", null)],
      }),
    );
    expect(html).not.toContain("$0.00");
    expect(html.match(/\$100\.00/g)).toHaveLength(3);
  });
});

describe("paid amount", () => {
  const rows = [row("a", "2026-12-01", 1993)];
  const bonus = {
    id: "b",
    user_id: "u",
    week_start: "2026-11-30",
    name: "Holiday bonus",
    amount: 625,
    bonus_date: null as string | null,
    created_at: "",
  };
  const payment = {
    user_id: "u",
    week_start: "2026-11-30",
    paid_date: "2026-12-11",
    amount: 2600,
    calculated_amount: 2618,
    created_at: "",
  };
  const render = (saved: typeof payment | null, calculated = 2618) =>
    renderToStaticMarkup(
      createElement(PaySheetTable, {
        weekStart: "2026-11-30",
        rows,
        bonuses: [bonus],
        payment: saved,
        calculated,
      }),
    );

  it("adds bonuses to the week total", () => {
    expect(calculatePaid(rows, [bonus])).toBe(2618);
    expect(calculatePaid([], [])).toBe(0);
    expect(getDefaultPaidDate("2026-11-30")).toBe("2026-12-11");
  });

  it("asks again only when the week changes after confirming", () => {
    expect(needsConfirmation(null, 2618)).toBe(true);
    expect(needsConfirmation(payment, 2618)).toBe(false);
    expect(needsConfirmation(payment, 2700)).toBe(true);
  });

  it("highlights the calculated amount until it is confirmed", () => {
    expect(render(null)).toContain("bg-orange-200");
    expect(render(null)).toContain("$2,618.00");
    expect(render(null)).toContain("Holiday bonus");
    expect(render(payment)).not.toContain("bg-orange-200");
    expect(render(payment)).toContain("Paid 12/11/26");
    expect(render(payment)).toContain("$2,600.00");
    expect(render(payment, 2700)).toContain("bg-orange-200");
  });

  it("accepts only plain dollar amounts", () => {
    expect(parseAmount("2618")).toBe(2618);
    expect(parseAmount("0.50")).toBe(0.5);
    expect(parseAmount("$1,993.00")).toBe(1993);
    expect(parseAmount("12,345,678")).toBe(12345678);
    for (const value of ["", "-5", "1.234", "NaN", "1e5", "95,50", null])
      expect(parseAmount(value)).toBeNull();
  });
});

describe("splitting a total", () => {
  it("splits evenly", () => {
    expect(splitAmount(382, 4)).toEqual([95.5, 95.5, 95.5, 95.5]);
  });

  it("puts leftover cents on the first rows so the total is exact", () => {
    expect(splitAmount(382, 3)).toEqual([127.34, 127.33, 127.33]);
    expect(splitAmount(0.02, 3)).toEqual([0.01, 0.01, 0]);
    for (const count of [1, 3, 6, 7, 19])
      expect(sumPay(splitAmount(1993.01, count).map((pay) => ({ pay })))).toBe(
        1993.01,
      );
  });
});

describe("bonuses with a date", () => {
  const rows = [row("a", "2026-12-01", 382), row("b", "2026-12-02", 382)];
  const bonus = (id: string, bonus_date: string | null, amount: number) => ({
    id,
    user_id: "u",
    week_start: "2026-11-30",
    name: `Bonus ${id}`,
    amount,
    bonus_date,
    created_at: "",
  });

  it("adds them to their day, even one without entries", () => {
    const days = groupByDay(rows, [
      bonus("x", "2026-12-04", 50),
      bonus("y", "2026-12-01", 100),
      bonus("z", null, 625),
    ]);
    expect(
      days.map((day) => [day.date, day.bonuses.length, day.total]),
    ).toEqual([
      ["2026-12-01", 1, 482],
      ["2026-12-02", 0, 382],
      ["2026-12-04", 1, 50],
    ]);
  });

  it("counts each bonus once in the week and paid totals", () => {
    const bonuses = [bonus("y", "2026-12-01", 100), bonus("z", null, 625)];
    const calculated = calculatePaid(rows, bonuses);
    const html = renderToStaticMarkup(
      createElement(PaySheetTable, {
        weekStart: "2026-11-30",
        rows,
        bonuses,
        calculated,
      }),
    );
    expect(calculated).toBe(1489);
    expect(html.match(/Bonus y/g)).toHaveLength(1);
    expect(html.match(/Bonus z/g)).toHaveLength(1);
    const footer = html.slice(html.indexOf("<tfoot>"));
    expect(footer.match(/\$[\d,.]+/g)).toEqual([
      "$864.00",
      "$625.00",
      "$1,489.00",
    ]);
  });
});
