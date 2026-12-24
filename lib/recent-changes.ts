import { formatShortDate, formatUsd } from "@/lib/pay-sheet";
import { SETTLEMENT_FIELDS } from "@/lib/settlement-form";
import type { Json, RecentAction } from "@/types/database";

type Row = Record<string, Json | undefined>;

const asRow = (value: Json): Row | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value : null;
const usd = (value: Json | undefined) =>
  value == null ? "blank" : formatUsd(Number(value));
const text = (value: Json | undefined) => String(value ?? "") || "blank";

function describeEntry(row: Row) {
  return `${formatShortDate(text(row.date))}, ${text(row.from)} to ${text(row.to)}, trailer ${text(row.trailer_num)}`;
}

function describeSheets(numbers: string[]) {
  if (!numbers.length) return "";
  const shown = numbers.slice(0, 3).join(", ");
  const more = numbers.length > 3 ? ` and ${numbers.length - 3} more` : "";
  return `Pay sheet ${shown}${more}`;
}

/** Says what a change did, such as "Added 6 entries", and to which rows. */
export function describeAction(action: RecentAction): {
  title: string;
  detail: string;
} {
  const before = asRow(action.first_old);
  const after = asRow(action.first_new);
  const row = after ?? before ?? {};
  const verb = !before ? "Added" : after ? "Edited" : "Deleted";

  if (action.table_name === "weekly_bonuses")
    return {
      title: `${verb === "Deleted" ? "Removed" : verb} a bonus`,
      detail: `${text(row.name)}, ${usd(row.amount)}`,
    };
  if (action.table_name === "weekly_payments")
    return {
      title: before ? "Changed a paid amount" : "Confirmed a paid amount",
      detail: `${usd(row.amount)} for the week of ${formatShortDate(text(row.week_start))}`,
    };

  const changed =
    before && after
      ? SETTLEMENT_FIELDS.filter(([name]) => before[name] !== after[name])
      : [];
  const onlyPay = changed.length === 1 && changed[0][0] === "pay";
  if (action.row_count > 1)
    return {
      title: `${onlyPay ? "Set gross pay on" : verb} ${action.row_count} entries`,
      detail: describeSheets(action.paysheet_nums ?? []),
    };
  const edits = changed.map(([name, label]) => {
    const show = name === "pay" ? usd : text;
    return `${label} from ${show(before?.[name])} to ${show(after?.[name])}`;
  });
  return {
    title: `${verb} 1 entry`,
    detail: [describeEntry(before ?? row), ...edits].join(". "),
  };
}

/** Explains a database error from listing, undoing or redoing. */
export function describeUndoError(code: string | undefined) {
  if (code === "PGRST202")
    return "Undo needs a database update first. Run the file 20261224220000_add_undo_history.sql in Supabase.";
  if (code === "TT001") return "This was already done. The list is up to date.";
  if (code === "TT002")
    return "These entries were changed or deleted later, so nothing was undone. Undo the later change first.";
  return "Could not reach your recent changes. Check your connection and try again.";
}
