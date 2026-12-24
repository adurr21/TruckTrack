import {
  formatShortDate,
  getShiftLabel,
  getWeekNumber,
  groupByDay,
  sumPay,
} from "@/lib/pay-sheet";
import type { Settlement } from "@/types/database";

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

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
}: {
  weekStart: string;
  rows: Settlement[];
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
                  {Number(row.pay) !== 0 &&
                    USD_FORMATTER.format(Number(row.pay))}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <th scope="row" colSpan={8} className={cell}>
                <span className="sr-only">{getShiftLabel(day.date)} total</span>
              </th>
              <td className={payCell}>{USD_FORMATTER.format(day.total)}</td>
            </tr>
          </tbody>
        ))}
        <tfoot>
          <tr className="font-bold">
            <th scope="row" colSpan={8} className={`${cell} text-left`}>
              Week {weekNumber} Totals
            </th>
            <td className={payCell}>{USD_FORMATTER.format(sumPay(rows))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
