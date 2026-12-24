"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import {
  getWeekStart,
  isValidDate,
  parseAmount,
  splitAmount,
} from "@/lib/pay-sheet";
import { createClient } from "@/utils/supabase/server";

type ActionResult = { error?: string };

const NOT_SIGNED_IN = { error: "You must be signed in." };

async function getSession() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

function getWeek(formData: FormData) {
  const week = formData.get("week_start");
  return isValidDate(week) && getWeekStart(week) === week ? week : null;
}

const needsDateColumn = {
  error:
    "Dates on bonuses need a database update first. Run the file 20261224230000_add_bonus_date.sql in Supabase.",
};
// PostgREST's code for a column that does not exist.
const isMissingColumn = (error: { code: string }) => error.code === "PGRST204";

const refresh = () => revalidatePath("/protected/dashboard/pay-sheet");

/** Splits the total evenly over the entries. A blank total clears their pay. */
export async function savePay(
  sheetIds: string[],
  total: string,
): Promise<ActionResult> {
  const ids = Array.from(new Set(sheetIds));
  const amount = parseAmount(total);
  if (!ids.length || (amount === null && total.trim()))
    return { error: "Enter a valid amount." };

  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;

  // An even split has at most two different amounts, so at most two updates.
  const idsByPay = new Map<number | null, string[]>();
  const shares = amount === null ? [] : splitAmount(amount, ids.length);
  ids.forEach((id, index) => {
    const pay = shares[index] ?? null;
    idsByPay.set(pay, [...(idsByPay.get(pay) ?? []), id]);
  });
  // Lets both updates be undone together.
  const actionId = randomUUID();
  const results = await Promise.all(
    Array.from(idsByPay, ([pay, group]) =>
      supabase
        .from("settlements")
        .update({ pay })
        .in("sheet_id", group)
        .eq("user_id", user.id)
        .select("sheet_id")
        .setHeader("x-action-id", actionId),
    ),
  );
  refresh();
  const saved = results.reduce(
    (count, result) => count + (result.data?.length ?? 0),
    0,
  );
  if (saved === ids.length) return {};
  return {
    error: saved
      ? "Some rows were not saved. Try again."
      : "Could not save the gross pay.",
  };
}

export async function addBonus(formData: FormData): Promise<ActionResult> {
  const week = getWeek(formData);
  const name = String(formData.get("name") ?? "").trim();
  const amount = parseAmount(formData.get("amount"));
  const date = formData.get("bonus_date");
  if (date && (!isValidDate(date) || getWeekStart(date) !== week))
    return { error: "Pick a day in this week." };
  if (!week || !name || name.length > 100 || !amount)
    return { error: "Enter a name and an amount above zero." };

  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;
  const { error } = await supabase.from("weekly_bonuses").insert({
    user_id: user.id,
    week_start: week,
    name,
    amount,
    ...(date ? { bonus_date: date } : {}),
  });
  if (error)
    return isMissingColumn(error)
      ? needsDateColumn
      : { error: "Could not save the bonus." };
  refresh();
  return {};
}

/** Moves a bonus to a day of its week. A blank date is for the whole week. */
export async function setBonusDate(
  id: string,
  date: string,
): Promise<ActionResult> {
  if (date && !isValidDate(date)) return { error: "Pick a day in this week." };
  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;
  const { data, error } = await supabase
    .from("weekly_bonuses")
    .update({ bonus_date: date || null })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id");
  if (error && isMissingColumn(error)) return needsDateColumn;
  if (error || !data.length)
    return { error: "Could not change the day of the bonus." };
  refresh();
  return {};
}

export async function deleteBonus(id: string): Promise<ActionResult> {
  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;
  const { error } = await supabase
    .from("weekly_bonuses")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { error: "Could not remove the bonus." };
  refresh();
  return {};
}

export async function savePayment(formData: FormData): Promise<ActionResult> {
  const week = getWeek(formData);
  const paidDate = formData.get("paid_date");
  const amount = parseAmount(formData.get("amount"));
  const calculated = parseAmount(formData.get("calculated_amount"));
  if (!week || !isValidDate(paidDate) || amount === null || calculated === null)
    return { error: "Enter a paid date and an amount." };

  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;
  const { error } = await supabase.from("weekly_payments").upsert(
    {
      user_id: user.id,
      week_start: week,
      paid_date: paidDate,
      amount,
      calculated_amount: calculated,
    },
    { onConflict: "user_id,week_start" },
  );
  if (error) return { error: "Could not save the paid amount." };
  refresh();
  return {};
}
