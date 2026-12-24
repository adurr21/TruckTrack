"use client";

import { useState } from "react";
import PaySheetPayCell from "@/components/pay-sheet-pay-cell";
import PaySheetSplit from "@/components/pay-sheet-split";
import {
  calculatePaid,
  formatShortDate,
  formatUsd,
  getShiftLabel,
  getWeekNumber,
  groupByDay,
  needsConfirmation,
} from "@/lib/pay-sheet";
import type { Settlement, WeeklyBonus, WeeklyPayment } from "@/types/database";

const COLUMNS = [
  "Truck #",
  "Dollie #",
  "To",
  "From",
  "Pro No",
  "Trailer #",
  "Pay Sheet #",
];

const cell = "border border-default-300 px-2 py-1";
const payCell = `${cell} border-l-2 border-l-foreground text-right tabular-nums`;

const checkbox = "size-4 shrink-0 cursor-pointer accent-primary";

const rowLabel = (date: string, index: number) =>
  `${getShiftLabel(date)} row ${index + 1}`;

export default function PaySheetTable({
  weekStart,
  rows,
  bonuses = [],
  payment = null,
  calculated,
}: {
  weekStart: string;
  rows: Settlement[];
  bonuses?: WeeklyBonus[];
  payment?: WeeklyPayment | null;
  /** Week total plus bonuses. Leave out to hide the Paid line. */
  calculated?: number;
}) {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const selectedRows = rows.filter((row) => selectedIds.has(row.sheet_id));
  const select = (changed: Settlement[], selected: boolean) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const { sheet_id } of changed) {
        if (selected) next.add(sheet_id);
        else next.delete(sheet_id);
      }
      return next;
    });
  const datedBonuses = bonuses.filter((bonus) => bonus.bonus_date);
  const weekBonuses = bonuses.filter((bonus) => !bonus.bonus_date);
  const weekNumber = getWeekNumber(weekStart);
  return (
    <div className="flex w-full flex-col gap-3">
      {rows.length > 0 && (
        <p className="text-sm text-default-500">
          Click a gross pay cell to type an amount, or tick several rows to
          split a total between them.
        </p>
      )}
      <div
        className="relative w-full overflow-x-auto"
        role="region"
        aria-label={`Week ${weekNumber} pay sheet`}
        tabIndex={0}
      >
        <table className="w-full min-w-[820px] border-collapse text-center text-sm">
          {groupByDay(rows, bonuses).map((day) => (
            <tbody key={day.date} className="border-b-2 border-b-foreground">
              <tr className="border-y-2 border-y-foreground font-bold">
                <th
                  scope="col"
                  className={`${cell} whitespace-nowrap text-left`}
                >
                  {getShiftLabel(day.date)}
                </th>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className={cell}>
                    {column}
                  </th>
                ))}
                <th scope="col" className={`${payCell} w-36`}>
                  <div className="flex items-center justify-between gap-2">
                    {day.rows.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label={`Select all rows for ${getShiftLabel(day.date)}`}
                        className={checkbox}
                        checked={day.rows.every((row) =>
                          selectedIds.has(row.sheet_id),
                        )}
                        onChange={(event) =>
                          select(day.rows, event.target.checked)
                        }
                      />
                    )}
                    <span className="ml-auto whitespace-nowrap">Gross Pay</span>
                  </div>
                </th>
              </tr>
              {day.rows.map((row, index) => (
                <tr
                  key={row.sheet_id}
                  className={
                    selectedIds.has(row.sheet_id)
                      ? "bg-primary/20"
                      : index % 2 === 0
                        ? "bg-default-100"
                        : undefined
                  }
                >
                  <td className={`${cell} text-right`}>
                    {index === 0 && formatShortDate(day.date)}
                  </td>
                  <td className={cell}>{row.truck_num}</td>
                  <td className={cell}>{row.dollie_num}</td>
                  <td className={cell}>{row.to}</td>
                  <td className={cell}>{row.from}</td>
                  <td className={cell}>{row.pro_no}</td>
                  <td className={cell}>{row.trailer_num}</td>
                  <td className={cell}>{row.paysheet_num}</td>
                  <td className={payCell}>
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${rowLabel(day.date, index)}`}
                        className={checkbox}
                        checked={selectedIds.has(row.sheet_id)}
                        onChange={(event) =>
                          select([row], event.target.checked)
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <PaySheetPayCell
                          row={row}
                          label={`gross pay, ${rowLabel(day.date, index)}`}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
              {day.bonuses.map((bonus, index) => (
                <tr key={bonus.id}>
                  <td className={`${cell} text-right`}>
                    {index === 0 &&
                      day.rows.length === 0 &&
                      formatShortDate(day.date)}
                  </td>
                  <th
                    scope="row"
                    colSpan={7}
                    className={`${cell} text-right font-normal`}
                  >
                    {bonus.name}
                  </th>
                  <td className={payCell}>{formatUsd(bonus.amount)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <th scope="row" colSpan={8} className={cell}>
                  <span className="sr-only">
                    {getShiftLabel(day.date)} total
                  </span>
                </th>
                <td className={payCell}>{formatUsd(day.total)}</td>
              </tr>
            </tbody>
          ))}
          <tfoot>
            <tr className="font-bold">
              <th scope="row" colSpan={8} className={`${cell} text-left`}>
                Week {weekNumber} Totals
              </th>
              <td className={payCell}>
                {formatUsd(calculatePaid(rows, datedBonuses))}
              </td>
            </tr>
            {weekBonuses.map((bonus) => (
              <tr key={bonus.id}>
                <th
                  scope="row"
                  colSpan={8}
                  className={`${cell} text-right font-normal`}
                >
                  {bonus.name}
                </th>
                <td className={payCell}>{formatUsd(bonus.amount)}</td>
              </tr>
            ))}
            {calculated !== undefined &&
              (payment && !needsConfirmation(payment, calculated) ? (
                <tr className="font-bold">
                  <th scope="row" colSpan={8} className={`${cell} text-right`}>
                    Paid {formatShortDate(payment.paid_date)}
                  </th>
                  <td
                    className={`${payCell} text-green-700 dark:text-green-400`}
                  >
                    {formatUsd(payment.amount)}
                  </td>
                </tr>
              ) : (
                <tr className="bg-orange-200 font-bold text-orange-950">
                  <th scope="row" colSpan={8} className={`${cell} text-right`}>
                    Paid (calculated, not confirmed)
                  </th>
                  <td className={payCell}>{formatUsd(calculated)}</td>
                </tr>
              ))}
          </tfoot>
        </table>
      </div>
      {selectedRows.length > 0 && (
        <PaySheetSplit
          rows={selectedRows}
          onDone={() => setSelectedIds(new Set())}
        />
      )}
    </div>
  );
}
