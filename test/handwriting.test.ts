import { describe, expect, it } from "vitest";
import {
  applyHandwriting,
  combineHandwriting,
  linesToText,
  readHandwriting,
  type Handwriting,
} from "@/lib/handwriting";
import {
  EMPTY_TRAILER,
  parsePaySheetText,
  type TripDraft,
} from "@/lib/pay-sheet-scan";
import type { TextLine } from "@/lib/text-recognition";

// Made-up values at the positions of a real sheet.
const line = (text: string, x0: number, y0: number, x1: number, y1: number) =>
  ({ text, x0, y0, x1, y1 }) satisfies TextLine;
const HEADER = [
  line("TO", 172, 1619, 229, 1662),
  line("FROM", 363, 1618, 462, 1658),
  line("WEIGHT", 579, 1617, 704, 1655),
  line("UP", 820, 1617, 875, 1659),
  line("DEL", 948, 1615, 1022, 1659),
  line("PRO NO", 1165, 1620, 1289, 1659),
  line("%", 1451, 1620, 1495, 1663),
  line("AMOUNT", 1554, 1624, 1693, 1663),
];
const PAGE = [
  line("PAYROLL DATE:", 92, 272, 344, 318),
  line("12/23/26", 507, 285, 625, 322),
  line("TRAILER NUMBER:", 93, 404, 380, 449),
  line("KESOA1234PUP TRAILER", 507, 414, 918, 450),
  line("TRUCK NO:", 923, 1310, 1091, 1346),
  line("PT2222", 1328, 1294, 1544, 1367),
  ...HEADER,
  line("KES", 159, 1682, 263, 1739),
  line("CHR", 352, 1680, 466, 1735),
  line("12,028", 561, 1680, 720, 1736),
  line("AP1234567", 1093, 1681, 1370, 1736),
  line("0A", 1432, 1681, 1522, 1737),
  line("I234", 1564, 1685, 1687, 1739),
  line("D03333", 803, 1691, 1005, 1754),
  line("Empty", 1139, 1729, 1297, 1820),
  line("OA", 1428, 1742, 1525, 1798),
  line("5678", 1569, 1741, 1687, 1795),
  line("DESTINATION:", 101, 2156, 318, 2192),
  line("KES", 345, 2159, 417, 2194),
];
const tilt = (lines: TextLine[], slope: number) =>
  lines.map((item) => {
    const shift = ((item.x0 + item.x1) / 2) * slope;
    return { ...item, y0: item.y0 + shift, y1: item.y1 + shift };
  });
const EXPECTED: Handwriting = {
  truck_num: "PT2222",
  dollie_num: "DO3333",
  rows: [
    { pro_no: "AP1234567", trailer_num: "OA1234" },
    { pro_no: "Empty", trailer_num: "OA5678" },
  ],
};

describe("reading a page", () => {
  it("joins labels and values for the printed part", () => {
    expect(parsePaySheetText(linesToText(PAGE))).toMatchObject({
      date: "2026-12-23",
      trailer_num: "OA1234",
    });
  });

  it("reads the table, joins % and AMOUNT, and fixes look-alikes", () => {
    expect(readHandwriting(PAGE)).toEqual(EXPECTED);
  });

  it("copes with a tilted scan and an unread % sign", () => {
    expect(readHandwriting(tilt(PAGE, 0.035))).toEqual(EXPECTED);
    expect(readHandwriting(tilt(PAGE, -0.035))).toEqual(EXPECTED);
    expect(readHandwriting(PAGE.filter(({ text }) => text !== "%"))).toEqual(
      EXPECTED,
    );
  });

  it("returns blanks for an empty table or an unknown page", () => {
    expect(readHandwriting(HEADER)).toEqual({
      truck_num: "",
      dollie_num: "",
      rows: [],
    });
    expect(readHandwriting([line("Hello", 0, 0, 50, 20)]).rows).toEqual([]);
  });
});

describe("adding handwriting to a trip", () => {
  const trip = (...trailers: Array<[string, string]>): TripDraft => ({
    date: "2026-12-23",
    truck_num: "PT1",
    to: "KES",
    from: "CHR",
    paysheet_num: "7000001",
    pageIndexes: [0],
    trailers: trailers.map(([trailer_num, pro_no]) => ({
      ...EMPTY_TRAILER,
      trailer_num,
      pro_no,
    })),
  });

  it("matches rows to printed trailers in any order", () => {
    const result = applyHandwriting(
      trip(["OA5678", "Empty"], ["OA1234", ""]),
      EXPECTED,
    );
    expect(result.truck_num).toBe("PT2222");
    expect(result.trailers).toMatchObject([
      { trailer_num: "OA5678", pro_no: "Empty", dollie_num: "DO3333" },
      { trailer_num: "OA1234", pro_no: "AP1234567", dollie_num: "" },
    ]);
  });

  it("keeps the printed trailer when the handwriting is misread", () => {
    const result = applyHandwriting(trip(["OA1284", ""]), {
      ...EXPECTED,
      truck_num: "",
      rows: [EXPECTED.rows[0]],
    });
    expect(result.truck_num).toBe("PT1");
    expect(result.trailers).toMatchObject([
      { trailer_num: "OA1284", pro_no: "AP1234567" },
    ]);
  });

  it("adds a trailer whose own page is missing", () => {
    const result = applyHandwriting(trip(["OA1234", ""]), EXPECTED);
    expect(result.trailers[1]).toMatchObject({
      trailer_num: "OA5678",
      pro_no: "Empty",
    });
  });

  it("uses the page that has the table filled in", () => {
    const blank = { truck_num: "PT2222", dollie_num: "", rows: [] };
    expect(combineHandwriting([blank, { ...EXPECTED, truck_num: "" }])).toEqual(
      EXPECTED,
    );
  });
});
