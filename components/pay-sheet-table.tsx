import {
  formatShortDate,
  formatUsd,
  getShiftLabel,
  getWeekNumber,
  groupByDay,
  needsConfirmation,
  sumPay,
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
  const weekNumber = getWeekNumber(weekStart);
  return (
    <div
      className="w-full overflow-x-auto"
      role="region"
      aria-label={`Week ${weekNumber} pay sheet`}
      tabIndex={0}
    >
      <table className="w-full min-w-[820px] border-collapse text-center text-sm">
        {groupByDay(rows).map((day) => (
          <tbody key={day.date} className="border-b-2 border-b-foreground">
            <tr className="border-y-2 border-y-foreground font-bold">
              <th scope="col" className={`${cell} whitespace-nowrap text-left`}>
                {getShiftLabel(day.date)}
              </th>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className={cell}>
                  {column}
                </th>
              ))}
              <th scope="col" className={`${payCell} text-center`}>
                Gross Pay
              </th>
            </tr>
            {day.rows.map((row, index) => (
              <tr
                key={row.sheet_id}
                className={index % 2 === 0 ? "bg-default-100" : undefined}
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
                  {row.pay !== null &&
                    Number(row.pay) !== 0 &&
                    formatUsd(row.pay)}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <th scope="row" colSpan={8} className={cell}>
                <span className="sr-only">{getShiftLabel(day.date)} total</span>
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
            <td className={payCell}>{formatUsd(sumPay(rows))}</td>
          </tr>
          {bonuses.map((bonus) => (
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
                <td className={`${payCell} text-green-700 dark:text-green-400`}>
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
  );
}
