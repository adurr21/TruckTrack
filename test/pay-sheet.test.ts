import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PaySheetTable from "@/components/pay-sheet-table";
import {
  addDays,
  getShiftLabel,
  getWeekNumber,
  getWeekStart,
  groupByDay,
  isValidDate,
  sumPay,
} from "@/lib/pay-sheet";
import type { Settlement } from "@/types/database";

const row = (sheet_id: string, date: string, pay: number): Settlement => ({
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
});
