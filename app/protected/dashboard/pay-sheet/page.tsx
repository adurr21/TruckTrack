import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@heroui/react";
import PaySheetTable from "@/components/pay-sheet-table";
import {
  addDays,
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
        <Button as={Link} href="/protected/dashboard" variant="flat">
          Back to dashboard
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          as={Link}
          href={weekHref(addDays(weekStart, -7))}
          variant="flat"
        >
          Previous week
        </Button>
        <Button as={Link} href={weekHref(addDays(weekStart, 7))} variant="flat">
          Next week
        </Button>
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
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          Could not load settlements.
        </p>
      ) : rows?.length ? (
        <PaySheetTable weekStart={weekStart} rows={rows} />
      ) : (
        <p className="py-10 text-center text-default-500">
          No job entries for this week.
        </p>
      )}
    </section>
  );
}
