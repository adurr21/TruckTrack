import { describe, expect, it } from "vitest";
import { describeAction, describeUndoError } from "@/lib/recent-changes";
import type { RecentAction } from "@/types/database";

const entry = {
  date: "2026-12-23",
  truck_num: "PT6447",
  dollie_num: "",
  to: "Gastonia, NC",
  from: "KES",
  pro_no: "AS5767191",
  trailer_num: "OA10918",
  paysheet_num: "6176537",
  pay: null,
};
const action = (change: Partial<RecentAction>): RecentAction => ({
  action_id: "a",
  created_at: "2026-12-24T22:00:00Z",
  table_name: "settlements",
  row_count: 1,
  paysheet_nums: ["6176537"],
  first_old: null,
  first_new: null,
  undone: false,
  ...change,
});

describe("describeAction", () => {
  it("counts the entries of an import and names its pay sheets", () => {
    expect(
      describeAction(
        action({
          row_count: 8,
          paysheet_nums: ["1", "2", "3", "4", "5"],
          first_new: entry,
        }),
      ),
    ).toEqual({
      title: "Added 8 entries",
      detail: "Pay sheet 1, 2, 3 and 2 more",
    });
  });

  it("shows what an edit changed", () => {
    const { title, detail } = describeAction(
      action({
        first_old: entry,
        first_new: { ...entry, dollie_num: "DO5541", pay: 382.5 },
      }),
    );
    expect(title).toBe("Edited 1 entry");
    expect(detail).toContain("trailer OA10918");
    expect(detail).toContain("Dollie # from blank to DO5541");
    expect(detail).toContain("Gross Pay from blank to $382.50");
  });

  it("names a split of gross pay", () => {
    expect(
      describeAction(
        action({
          row_count: 3,
          first_old: entry,
          first_new: { ...entry, pay: 100 },
        }),
      ).title,
    ).toBe("Set gross pay on 3 entries");
  });

  it("describes a delete, a bonus and a paid amount", () => {
    expect(describeAction(action({ first_old: entry })).title).toBe(
      "Deleted 1 entry",
    );
    expect(
      describeAction(
        action({
          table_name: "weekly_bonuses",
          first_old: { name: "Holiday bonus", amount: 625 },
        }),
      ),
    ).toEqual({ title: "Removed a bonus", detail: "Holiday bonus, $625.00" });
    expect(
      describeAction(
        action({
          table_name: "weekly_payments",
          first_new: { week_start: "2026-11-30", amount: 2618 },
        }),
      ).title,
    ).toBe("Confirmed a paid amount");
  });
});

describe("describeUndoError", () => {
  it("says which file to run when the database is not updated", () => {
    expect(describeUndoError("PGRST202")).toContain(
      "20261224220000_add_undo_history.sql",
    );
  });
});
