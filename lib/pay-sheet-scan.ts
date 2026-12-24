import {
  EMPTY_SETTLEMENT_FORM,
  isIsoDate,
  type SettlementFormValues,
} from "@/lib/settlement-form";

/** The printed values on one page. Blank means the value could not be read. */
export type ScannedPage = {
  paysheet_num: string;
  date: string;
  to: string;
  from: string;
  trailer_num: string;
  isEmptyTrailer: boolean;
  manifestPrinted: string;
};

export type TrailerDraft = Pick<
  SettlementFormValues,
  "trailer_num" | "pro_no" | "dollie_num" | "pay"
>;

/** One trip: the values its trailers share, and a draft for each trailer. */
export type TripDraft = Pick<
  SettlementFormValues,
  "date" | "truck_num" | "to" | "from" | "paysheet_num"
> & { pageIndexes: number[]; trailers: TrailerDraft[] };

export const EMPTY_TRAILER: TrailerDraft = {
  trailer_num: "",
  pro_no: "",
  dollie_num: "",
  pay: "",
};

function mostCommon(values: string[]) {
  let best = "";
  let bestCount = 0;
  for (const value of values) {
    const count = values.filter((other) => other === value).length;
    if (count > bestCount) [best, bestCount] = [value, count];
  }
  return best;
}

function parseDate(text: string) {
  const match = text.match(
    /PAYROLL\s*DATE\W*(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/i,
  );
  if (!match) return "";
  const [, month, day, year] = match;
  const iso = `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : "";
}

// The sheet prints the trailer as KESOA1234. The % and AMOUNT columns, and the
// app, leave out the terminal code in front and use OA1234.
function parseTrailer(text: string) {
  const match = text.match(
    /TRAILER\s*NUMBER[^A-Z0-9]*([A-Z0-9]*?)(\d{3,6})(?!\d)/i,
  );
  if (!match) return "";
  const prefix = match[1].slice(-2).toUpperCase().replace(/0/g, "O");
  return `${prefix}${match[2]}`;
}

export function parsePaySheetText(text: string): ScannedPage | null {
  const value = (pattern: RegExp) =>
    text.match(pattern)?.[1]?.trim().toUpperCase() ?? "";
  const page: ScannedPage = {
    // The number is printed in the title and again at the foot of the page.
    paysheet_num: mostCommon(
      Array.from(
        text.matchAll(/PAY\s*SHEET[^A-Z0-9]*(\d{5,9})\b/gi),
        (match) => match[1],
      ),
    ),
    date: parseDate(text),
    to: value(/DESTINATION\s*TERMINAL[^A-Z0-9]*([A-Z]{2,5})\b/i),
    from: value(/ORIGIN\s*TERMINAL[^A-Z0-9]*([A-Z]{2,5})\b/i),
    trailer_num: parseTrailer(text),
    isEmptyTrailer: /TOTAL\s*WEIGHT[^A-Z0-9]*0(?![\d,.])/i.test(text),
    manifestPrinted: value(
      /MANIFEST\s*PRINTED\W*(\d{1,2}\/\d{1,2}\/\d{4}\s*\d{1,2}:\d{2}:\d{2})/i,
    ),
  };
  const isPaySheet = Boolean(page.paysheet_num || page.trailer_num);
  return isPaySheet ? page : null;
}

// The pages of one trip are printed together. Allow for a misread digit or two.
function isSamePrintTime(a: string, b: string) {
  if (!a || !b) return true;
  if (a.length !== b.length) return false;
  return Array.from(a).filter((char, i) => char !== b[i]).length <= 2;
}

function isSameTrip(a: ScannedPage, b: ScannedPage) {
  return (
    Boolean(a.date && a.to && a.from) &&
    a.date === b.date &&
    a.to === b.to &&
    a.from === b.from &&
    isSamePrintTime(a.manifestPrinted, b.manifestPrinted)
  );
}

/**
 * Turns the pages of a scan into trips. Each trailer has its own page, but the
 * driver lists both trailers on the first page and logs them under its number,
 * so back-to-back pages of one trip share the first page's pay sheet number.
 */
export function buildTripDrafts(
  pages: Array<ScannedPage | null>,
  truckNum: string,
): TripDraft[] {
  const trips: TripDraft[] = [];
  let previous: ScannedPage | null = null;
  pages.forEach((page, index) => {
    if (!page) {
      previous = null;
      return;
    }
    const trailer: TrailerDraft = {
      ...EMPTY_TRAILER,
      trailer_num: page.trailer_num,
      pro_no: page.isEmptyTrailer ? "Empty" : "",
    };
    const trip = trips[trips.length - 1];
    // The same sheet again is a second copy, not another trailer of the trip.
    const isCopy = trip?.pageIndexes.some(
      (other) =>
        page.paysheet_num && pages[other]?.paysheet_num === page.paysheet_num,
    );
    if (previous && !isCopy && isSameTrip(previous, page)) {
      trip.pageIndexes.push(index);
      trip.trailers.push(trailer);
    } else {
      trips.push({
        date: page.date,
        truck_num: truckNum,
        to: page.to,
        from: page.from,
        paysheet_num: page.paysheet_num,
        pageIndexes: [index],
        trailers: [trailer],
      });
    }
    previous = page;
  });
  return trips;
}

/** Oldest first, and in pay sheet order within a day, however files were picked. */
export function sortTrips(trips: TripDraft[]) {
  return [...trips].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.paysheet_num.localeCompare(b.paysheet_num, undefined, {
        numeric: true,
      }),
  );
}

type EntryNumbers = Pick<SettlementFormValues, "paysheet_num" | "trailer_num">;

/** Two entries with the same key are for the same trailer on the same sheet. */
export const entryKey = (entry: EntryNumbers) =>
  `${entry.paysheet_num.trim()}|${entry.trailer_num.trim().toUpperCase()}`;

/** For each entry, whether an earlier one in the list has the same key. */
export function findRepeats(entries: EntryNumbers[]) {
  const seen = new Set<string>();
  return entries.map((entry) => {
    const key = entryKey(entry);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

export function tripToSettlements(trip: TripDraft): SettlementFormValues[] {
  return trip.trailers.map((trailer) => ({
    ...EMPTY_SETTLEMENT_FORM,
    date: trip.date,
    truck_num: trip.truck_num,
    to: trip.to,
    from: trip.from,
    paysheet_num: trip.paysheet_num,
    ...trailer,
  }));
}
