import {
  EMPTY_TRAILER,
  type TrailerDraft,
  type TripDraft,
} from "@/lib/pay-sheet-scan";
import type { TextLine } from "@/lib/text-recognition";

/** The handwritten values on one page. Blank means not written or not read. */
export type Handwriting = {
  truck_num: string;
  dollie_num: string;
  rows: Array<{ pro_no: string; trailer_num: string }>;
};

const middleX = (line: TextLine) => (line.x0 + line.x1) / 2;
const middleY = (line: TextLine) => (line.y0 + line.y1) / 2;
const height = (line: TextLine) => line.y1 - line.y0;
const alphanumeric = (text: string) =>
  text.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Letters and digits that look alike, for places where only one can appear.
const toDigits = (text: string) =>
  text
    .replace(/[OQD]/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/B/g, "8");
const toLetters = (text: string) =>
  text
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/5/g, "S")
    .replace(/8/g, "B");

/** Joins lines that sit side by side, so a label and its value share a row. */
export function linesToText(lines: TextLine[]) {
  const rows: TextLine[][] = [];
  for (const line of [...lines].sort((a, b) => a.x0 - b.x0)) {
    const row = rows.find((candidate) => {
      const last = candidate[candidate.length - 1];
      return (
        Math.abs(middleY(last) - middleY(line)) <
        Math.min(height(last), height(line)) / 2
      );
    });
    if (row) row.push(line);
    else rows.push([line]);
  }
  return rows
    .sort((a, b) => a[0].y0 - b[0].y0)
    .map((row) => row.map((line) => line.text).join(" "))
    .join("\n");
}

function readTruck(lines: TextLine[]) {
  const label = lines.find((line) => /TRUCK\s*NO/i.test(line.text));
  if (!label) return "";
  const joined = alphanumeric(label.text.replace(/.*TRUCK\s*NO/i, ""));
  const value = lines
    .filter(
      (line) =>
        line.x0 > label.x1 &&
        Math.abs(middleY(line) - middleY(label)) < height(label),
    )
    .sort((a, b) => a.x0 - b.x0)
    .map((line) => alphanumeric(line.text))
    .join("");
  const truck = joined || value;
  return /\d{2}/.test(truck) ? truck : "";
}

type Column = "weight" | "dolly" | "pro" | "percent" | "amount";

export function readHandwriting(lines: TextLine[]): Handwriting {
  const result: Handwriting = {
    truck_num: readTruck(lines),
    dollie_num: "",
    rows: [],
  };
  const pro = lines.find((line) => /^\W*PRO\s*NO\W*$/i.test(line.text));
  if (!pro) return result;
  const header = (pattern: RegExp) =>
    lines.find(
      (line) =>
        pattern.test(line.text.trim()) &&
        Math.abs(middleY(line) - middleY(pro)) < height(pro) * 1.5,
    );
  const weight = header(/^WEIGHT$/i);
  const up = header(/^UP$/i);
  const del = header(/^DEL$/i);
  const percent = header(/^%$/);
  const amount = header(/^AMOUNT$/i);
  if (!weight || !up || !del || !amount) return result;

  // Scans are often slightly tilted, so measure rows along the header line.
  const slope =
    (middleY(amount) - middleY(weight)) / (middleX(amount) - middleX(weight));
  const level = (line: TextLine) =>
    middleY(line) - slope * (middleX(line) - middleX(pro));

  const between = (a: number, b: number) => (a + b) / 2;
  // The % sign is small and easily missed. Its column is next to AMOUNT.
  const percentX = percent
    ? middleX(percent)
    : middleX(amount) - (middleX(amount) - middleX(pro)) * 0.38;
  const starts: Array<[Column, number]> = [
    ["weight", weight.x0 - (weight.x1 - weight.x0) / 2],
    ["dolly", between(weight.x1, up.x0)],
    ["pro", between(del.x1, pro.x0)],
    ["percent", between(pro.x1, percentX)],
    ["amount", between(percentX, amount.x0)],
  ];
  const foot = lines
    .filter(
      (line) =>
        line.y0 > pro.y1 && /^\W*(DESTINATION|PAY\s*SHEET)/i.test(line.text),
    )
    .reduce((top, line) => Math.min(top, line.y0), Infinity);

  const rows: Array<{ y: number; cells: Partial<Record<Column, string>> }> = [];
  for (const line of lines
    .filter((line) => level(line) > pro.y1 && line.y1 <= foot)
    .sort((a, b) => level(a) - level(b))) {
    const column = starts.filter(([, start]) => middleX(line) >= start).pop();
    const text = alphanumeric(line.text);
    if (!column || !text) continue;
    if (column[0] === "dolly") {
      // The dolly number runs across the UP and DEL columns, between two rows.
      result.dollie_num += text;
      continue;
    }
    const row = rows.find(
      (candidate) =>
        !candidate.cells[column[0]] &&
        Math.abs(candidate.y - level(line)) < height(line) * 0.6,
    );
    if (row) row.cells[column[0]] = text;
    else rows.push({ y: level(line), cells: { [column[0]]: text } });
  }

  result.dollie_num = result.dollie_num.replace(
    /^[D0O][O0Q](?=.{3})(.*)$/,
    (_, digits: string) => `DO${toDigits(digits)}`,
  );
  result.rows = rows
    .map(({ cells }) => ({
      pro_no: cells.pro === "EMPTY" ? "Empty" : (cells.pro ?? ""),
      // The % and AMOUNT columns together are the trailer number.
      trailer_num:
        toLetters(cells.percent ?? "") + toDigits(cells.amount ?? ""),
    }))
    .filter((row) => row.pro_no || row.trailer_num);
  return result;
}

/**
 * Adds handwritten values to a trip. Printed values are more reliable, so they
 * win, and are used to match each table row to its trailer.
 */
export function applyHandwriting(
  trip: TripDraft,
  handwriting: Handwriting,
): TripDraft {
  const unmatched = [...handwriting.rows];
  const takeRow = (trailer: TrailerDraft) => {
    const index = unmatched.findIndex(
      (row) => row.trailer_num && row.trailer_num === trailer.trailer_num,
    );
    return index < 0 ? undefined : unmatched.splice(index, 1)[0];
  };
  const matched = trip.trailers.map(takeRow);
  const trailers = trip.trailers.map((trailer, index) => {
    const row = matched[index] ?? unmatched.shift();
    return {
      ...trailer,
      trailer_num: trailer.trailer_num || row?.trailer_num || "",
      pro_no: trailer.pro_no || row?.pro_no || "",
    };
  });
  // Rows left over are trailers whose own page is not in the PDF.
  trailers.push(...unmatched.map((row) => ({ ...EMPTY_TRAILER, ...row })));
  // One dolly connects the pair, and it is logged on the first trailer.
  trailers[0] = { ...trailers[0], dollie_num: handwriting.dollie_num };
  return {
    ...trip,
    truck_num: handwriting.truck_num || trip.truck_num,
    trailers,
  };
}

/** The driver fills in the table on one page of a trip, usually the first. */
export function combineHandwriting(pages: Handwriting[]): Handwriting {
  const table = pages.find((page) => page.rows.length) ?? pages[0];
  return {
    ...table,
    truck_num:
      table.truck_num || pages.find((page) => page.truck_num)?.truck_num || "",
  };
}
