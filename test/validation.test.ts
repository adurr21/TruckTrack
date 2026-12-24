import { describe, expect, it } from "vitest";
import {
  toSettlementPayload,
  validateSettlement,
  type SettlementFormValues,
} from "@/lib/settlement-form";

const valid: SettlementFormValues = {
  date: "2026-12-23",
  truck_num: "PT1",
  dollie_num: "",
  to: "KES",
  from: "CHR",
  pro_no: "Empty",
  trailer_num: " OA1234 ",
  paysheet_num: "7000001",
  pay: "",
};

describe("settlement validation", () => {
  it("allows a blank dolly number and pay", () => {
    expect(validateSettlement(valid)).toEqual({});
    expect(toSettlementPayload(valid)).toMatchObject({
      dollie_num: "",
      trailer_num: "OA1234",
      pay: null,
    });
    expect(toSettlementPayload({ ...valid, pay: "0" }).pay).toBe(0);
  });

  it("rejects blank text, bad dates and bad amounts", () => {
    expect(validateSettlement({ ...valid, truck_num: "  " })).toHaveProperty(
      "truck_num",
    );
    expect(validateSettlement({ ...valid, date: "2026-02-30" })).toHaveProperty(
      "date",
    );
    for (const pay of ["-1", "NaN", "abc", "1e12"])
      expect(validateSettlement({ ...valid, pay })).toHaveProperty("pay");
    expect(
      validateSettlement({ ...valid, to: "x".repeat(101) }),
    ).toHaveProperty("to");
  });
});
