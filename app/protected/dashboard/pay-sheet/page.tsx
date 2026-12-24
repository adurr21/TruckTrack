import { Fragment } from "react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import RecentChanges from "@/components/recent-changes";
import PaySheetTable from "@/components/pay-sheet-table";
import PaySheetPayment from "@/components/pay-sheet-payment";
import {
  addDays,
  calculatePaid,
  formatShortDate,
  getWeekNumber,
  getWeekStart,
  isValidDate,
} from "@/lib/pay-sheet";
import { createClient } from "@/utils/supabase/server";

const weekHref = (date: string) =>
  `/protected/dashboard/pay-sheet?week=${date}`;

export default async function PaySheetPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string | string[] }>;
}) {
  const { week } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return redirect("/sign-in");

  // Without a chosen week, open the most recent one that has entries.
  let date = isValidDate(week) ? week : null;
  let failed = false;
  if (!date) {
    const { data: latest, error } = await supabase
      .from("settlements")
      .select("date")
      .eq("user_id", user.id)
      .order("date", { ascending: false })
      .limit(1)
      .maybeSingle();
    failed = Boolean(error);
    date = latest?.date ?? new Date().toISOString().slice(0, 10);
  }

  const weekStart = getWeekStart(date);
  const weekEnd = addDays(weekStart, 6);
  const { data: rows, error } = await supabase
    .from("settlements")
    .select("*")
    .eq("user_id", user.id)
    .gte("date", weekStart)
    .lte("date", weekEnd)
    .order("date", { ascending: true })
    .order("created_at", { ascending: true })
    .order("sheet_id", { ascending: true });
  failed ||= Boolean(error);

  const [bonusResult, paymentResult] = await Promise.all([
    supabase
      .from("weekly_bonuses")
      .select("*")
      .eq("user_id", user.id)
      .eq("week_start", weekStart)
      .order("created_at", { ascending: true }),
    supabase
      .from("weekly_payments")
      .select("*")
      .eq("user_id", user.id)
      .eq("week_start", weekStart)
      .maybeSingle(),
  ]);
  // The sheet still works without these, so they fail separately.
  const paymentFailed = Boolean(bonusResult.error || paymentResult.error);
  const bonuses = bonusResult.data ?? [];
  const payment = paymentResult.data;
  const calculated = calculatePaid(rows ?? [], bonuses);
  const hasPay = Boolean(rows?.length || bonuses.length);

  return (
    <section className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-danger">
            Week {getWeekNumber(weekStart)}
          </h1>
          <p className="text-sm text-default-500">
            {formatShortDate(weekStart)} to {formatShortDate(weekEnd)}
          </p>
        </div>
        <LinkButton href="/protected/dashboard" variant="flat">
          Back to dashboard
        </LinkButton>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <LinkButton href={weekHref(addDays(weekStart, -7))} variant="flat">
          Previous week
        </LinkButton>
        <LinkButton href={weekHref(addDays(weekStart, 7))} variant="flat">
          Next week
        </LinkButton>
        <form className="flex items-center gap-2">
          <label htmlFor="pay-sheet-week" className="text-sm">
            Go to date
          </label>
          <input
            key={weekStart}
            id="pay-sheet-week"
            type="date"
            name="week"
            defaultValue={weekStart}
            required
            className="h-10 rounded-lg bg-default-100 px-3 text-base"
          />
          <Button type="submit" variant="flat">
            Go
          </Button>
        </form>
        <RecentChanges />
      </div>
      {/* One key for both, so changing week resets them together. */}
      <Fragment key={weekStart}>
        {failed ? (
          <p role="alert" className="text-sm text-danger">
            Could not load settlements.
          </p>
        ) : hasPay || payment ? (
          <PaySheetTable
            weekStart={weekStart}
            rows={rows ?? []}
            bonuses={paymentFailed ? [] : bonuses}
            payment={payment}
            calculated={paymentFailed ? undefined : calculated}
          />
        ) : (
          <p className="py-10 text-center text-default-500">
            No job entries for this week.
          </p>
        )}
        {!failed &&
          (paymentFailed ? (
            <p role="alert" className="text-sm text-danger">
              Could not load bonuses and the paid amount.
            </p>
          ) : (
            <PaySheetPayment
              weekStart={weekStart}
              calculated={calculated}
              hasPay={hasPay}
              bonuses={bonuses}
              payment={payment}
            />
          ))}
      </Fragment>
    </section>
  );
}
