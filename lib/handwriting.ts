import {
  EMPTY_TRAILER,
  type TrailerDraft,
  type TripDraft,
} from "@/lib/pay-sheet-scan";

/** What a vision model read from the handwritten part of a pay sheet. */
export type Handwriting = {
  truck_num: string;
  dollie_num: string;
  rows: Array<{ pro_no: string; trailer_num: string }>;
};

export const HANDWRITING_SCHEMA = {
  type: "object",
  properties: {
    truck_number: { type: "string" },
    dolly_number: { type: "string" },
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pro_number: { type: "string" },
          percent: { type: "string" },
          amount: { type: "string" },
        },
        required: ["pro_number", "percent", "amount"],
      },
    },
  },
  required: ["truck_number", "dolly_number", "rows"],
};

export const HANDWRITING_PROMPT = `This is the lower part of a trucking pay sheet with handwritten values. Copy exactly what is written, character by character. Use an empty string for anything blank or unreadable. Do not guess.
- truck_number: the value after "TRUCK NO:", usually two letters and four digits.
- dolly_number: a value starting with DO written across the UP and DEL columns, if there is one.
- rows: one item for each table row that has handwriting, from top to bottom. pro_number is the PRO NO column, which may say Empty. percent is the % column, usually two letters. amount is the AMOUNT column, usually four or five digits.`;

const clean = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 30)
    : "";

export function parseHandwriting(content: string): Handwriting | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { truck_number, dolly_number, rows } = data as Record<string, unknown>;
  return {
    truck_num: clean(truck_number),
    dollie_num: clean(dolly_number),
    rows: (Array.isArray(rows) ? rows : [])
      .slice(0, 20)
      .map((row: Record<string, unknown> | null) => {
        const pro = clean(row?.pro_number);
        return {
          pro_no: pro === "EMPTY" ? "Empty" : pro,
          // The % and AMOUNT columns together are the trailer number.
          trailer_num: clean(row?.percent) + clean(row?.amount),
        };
      })
      .filter((row) => row.pro_no || row.trailer_num),
  };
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
