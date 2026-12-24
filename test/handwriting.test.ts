import { describe, expect, it } from "vitest";
import { applyHandwriting, parseHandwriting } from "@/lib/handwriting";
import { EMPTY_TRAILER, type TripDraft } from "@/lib/pay-sheet-scan";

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
const answer = (rows: string[][], truck = "PT 2222") =>
  parseHandwriting(
    JSON.stringify({
      truck_number: truck,
      dolly_number: "do3333",
      rows: rows.map(([pro_number, percent, amount]) => ({
        pro_number,
        percent,
        amount,
      })),
    }),
  )!;

describe("handwriting", () => {
  it("joins percent and amount into the trailer number", () => {
    expect(
      answer([
        ["ap123", "OA", "1234"],
        ["empty", "OA", "5678"],
      ]),
    ).toEqual({
      truck_num: "PT2222",
      dollie_num: "DO3333",
      rows: [
        { pro_no: "AP123", trailer_num: "OA1234" },
        { pro_no: "Empty", trailer_num: "OA5678" },
      ],
    });
  });

  it("matches rows to printed trailers in any order", () => {
    const result = applyHandwriting(
      trip(["OA1234", ""], ["OA5678", "Empty"]),
      answer([
        ["", "OA", "5678"],
        ["AP123", "OA", "1234"],
      ]),
    );
    expect(result.truck_num).toBe("PT2222");
    expect(result.trailers).toMatchObject([
      { trailer_num: "OA1234", pro_no: "AP123", dollie_num: "DO3333" },
      { trailer_num: "OA5678", pro_no: "Empty", dollie_num: "" },
    ]);
  });

  it("keeps the printed trailer when the handwriting is misread", () => {
    const result = applyHandwriting(
      trip(["OA1234", ""]),
      answer([["AP123", "OA", "1284"]], ""),
    );
    expect(result.truck_num).toBe("PT1");
    expect(result.trailers).toMatchObject([
      { trailer_num: "OA1234", pro_no: "AP123" },
    ]);
  });

  it("adds a trailer whose own page is missing", () => {
    const result = applyHandwriting(
      trip(["OA1234", ""]),
      answer([
        ["AP123", "OA", "1234"],
        ["Empty", "OA", "5678"],
      ]),
    );
    expect(result.trailers).toHaveLength(2);
    expect(result.trailers[1]).toMatchObject({
      trailer_num: "OA5678",
      pro_no: "Empty",
    });
  });

  it("rejects an answer that is not JSON", () => {
    expect(parseHandwriting("Sure! Here is")).toBeNull();
    expect(parseHandwriting('"text"')).toBeNull();
  });
});
