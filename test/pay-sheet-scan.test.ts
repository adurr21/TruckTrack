import { describe, expect, it } from "vitest";
import {
  buildTripDrafts,
  parsePaySheetText,
  tripToSettlements,
} from "@/lib/pay-sheet-scan";

// Text in the shape the reader returns, with made-up values.
const pageText = ({
  sheet = "7000001",
  trailer = "KESOA1234 ~~ PUP TRAILER",
  weight = "12,028 ll I |",
  to = "KES",
  printed = "12/24/2026 01:43:34 AM",
} = {}) => `RN mrs ae
SETTLEMENT PAY SHEET # ${sheet}
DRIVERS NAME: DRIVER, SAMPLE
PAYROLL DATE: 12/23/26
DESTINATION TERMINAL: ${to}
ORIGIN TERMINAL: CHR
TRAILER NUMBER: ${trailer}
TOTAL REVENUE: $268.89
TOTAL WEIGHT: ${weight}
MANIFEST PRINTED: ${printed}
DEPARTURE DATE: 12/24/2026 ${sheet}
DESTINATION: ${to}
PAY SHEET #: ${sheet}`;

describe("pay sheet scan", () => {
  it("reads the printed values and uses the payroll date", () => {
    expect(parsePaySheetText(pageText())).toEqual({
      paysheet_num: "7000001",
      date: "2026-12-23",
      to: "KES",
      from: "CHR",
      trailer_num: "OA1234",
      isEmptyTrailer: false,
      manifestPrinted: "12/24/2026 01:43:34",
    });
  });

  it("copes with a tick mark or a zero misread in the trailer number", () => {
    const trailer = (value: string) =>
      parsePaySheetText(pageText({ trailer: value }))?.trailer_num;
    expect(trailer("KESOA1234— PUP TRAILER")).toBe("OA1234");
    expect(trailer("KES0A1234 PUP TRAILER")).toBe("OA1234");
    expect(trailer("KESOA10918 PUP TRAILER")).toBe("OA10918");
  });

  it("leaves unreadable values blank and rejects other documents", () => {
    const page = parsePaySheetText("SETTLEMENT PAY SHEET # 7000001");
    expect(page).toMatchObject({ date: "", to: "", trailer_num: "" });
    expect(
      parsePaySheetText(pageText().replace("12/23/26", "13/45/26"))?.date,
    ).toBe("");
    expect(parsePaySheetText("Grocery list: milk")).toBeNull();
  });

  it("logs both trailers of a trip under the first pay sheet number", () => {
    const pages = [
      parsePaySheetText(pageText()),
      parsePaySheetText(
        pageText({
          sheet: "7000002",
          trailer: "KESOA5678 PUP",
          weight: "0 I |",
          printed: "12/24/2026 01:48:34 AM",
        }),
      ),
    ];
    const trips = buildTripDrafts(pages, "PT1");
    expect(trips).toHaveLength(1);
    expect(tripToSettlements(trips[0])).toMatchObject([
      {
        paysheet_num: "7000001",
        trailer_num: "OA1234",
        pro_no: "",
        truck_num: "PT1",
      },
      { paysheet_num: "7000001", trailer_num: "OA5678", pro_no: "Empty" },
    ]);
  });

  it("keeps different trips apart", () => {
    const pages = [
      parsePaySheetText(pageText()),
      parsePaySheetText(pageText({ sheet: "7000003", to: "GAS" })),
      parsePaySheetText(
        pageText({
          sheet: "7000004",
          to: "GAS",
          printed: "12/24/2026 09:00:00 PM",
        }),
      ),
    ];
    expect(buildTripDrafts(pages, "").map((trip) => trip.paysheet_num)).toEqual(
      ["7000001", "7000003", "7000004"],
    );
  });
});
