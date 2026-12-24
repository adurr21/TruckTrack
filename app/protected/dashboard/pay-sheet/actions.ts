"use server";

import { revalidatePath } from "next/cache";
import { getWeekStart, isValidDate, parseAmount } from "@/lib/pay-sheet";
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

const refresh = () => revalidatePath("/protected/dashboard/pay-sheet");

export async function addBonus(formData: FormData): Promise<ActionResult> {
  const week = getWeek(formData);
  const name = String(formData.get("name") ?? "").trim();
  const amount = parseAmount(formData.get("amount"));
  if (!week || !name || name.length > 100 || !amount)
    return { error: "Enter a name and an amount above zero." };

  const { supabase, user } = await getSession();
  if (!user) return NOT_SIGNED_IN;
  const { error } = await supabase
    .from("weekly_bonuses")
    .insert({ user_id: user.id, week_start: week, name, amount });
  if (error) return { error: "Could not save the bonus." };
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
