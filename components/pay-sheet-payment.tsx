"use client";

import { type FormEvent, useState, useTransition } from "react";
import { Button } from "@heroui/react";
import { Trash2 } from "lucide-react";
import {
  addBonus,
  deleteBonus,
  savePayment,
  setBonusDate,
} from "@/app/protected/dashboard/pay-sheet/actions";
import {
  addDays,
  formatShortDate,
  formatUsd,
  getDefaultPaidDate,
  getShiftLabel,
  needsConfirmation,
} from "@/lib/pay-sheet";
import type { WeeklyBonus, WeeklyPayment } from "@/types/database";

const field =
  "h-10 w-full rounded-lg bg-default-100 px-3 text-base text-foreground";
const card =
  "flex flex-1 flex-col gap-3 rounded-lg border border-default-300 p-4";

function DayOptions({ weekStart }: { weekStart: string }) {
  return (
    <>
      <option value="">Whole week</option>
      {[0, 1, 2, 3, 4, 5, 6].map((offset) => {
        const date = addDays(weekStart, offset);
        return (
          <option key={date} value={date}>
            {getShiftLabel(date)}, {formatShortDate(date)}
          </option>
        );
      })}
    </>
  );
}

export default function PaySheetPayment({
  weekStart,
  calculated,
  hasPay,
  bonuses,
  payment,
}: {
  weekStart: string;
  calculated: number;
  hasPay: boolean;
  bonuses: WeeklyBonus[];
  payment: WeeklyPayment | null;
}) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unconfirmed = needsConfirmation(payment, calculated);

  const run = (
    action: () => Promise<{ error?: string }>,
    onSaved?: () => void,
  ) =>
    startTransition(async () => {
      setError(null);
      try {
        const result = await action();
        if (result.error) setError(result.error);
        else onSaved?.();
      } catch {
        setError("Could not save. Check your connection and try again.");
      }
    });

  const handleBonus = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    run(
      () => addBonus(formData),
      () => form.reset(),
    );
  };

  const handlePayment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    run(
      () => savePayment(formData),
      () => setEditing(false),
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        {(hasPay || payment) && (
          <section className={card} aria-labelledby="paid-heading">
            <h2 id="paid-heading" className="font-semibold">
              Paid amount
            </h2>
            {unconfirmed || editing ? (
              <form onSubmit={handlePayment} className="flex flex-col gap-3">
                <p className="text-sm text-default-500">
                  {payment && unconfirmed
                    ? `This week changed after you confirmed ${formatUsd(payment.amount)}. It now adds up to ${formatUsd(calculated)}.`
                    : `This week adds up to ${formatUsd(calculated)}. Change the amount if you were paid something else.`}
                </p>
                <input type="hidden" name="week_start" value={weekStart} />
                <input
                  type="hidden"
                  name="calculated_amount"
                  value={calculated.toFixed(2)}
                />
                <div className="flex gap-3">
                  <label className="flex-1 text-sm">
                    Paid date
                    <input
                      type="date"
                      name="paid_date"
                      required
                      defaultValue={
                        payment?.paid_date ?? getDefaultPaidDate(weekStart)
                      }
                      className={field}
                    />
                  </label>
                  <label className="flex-1 text-sm">
                    Amount
                    <input
                      key={calculated}
                      type="number"
                      name="amount"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={(payment && !unconfirmed
                        ? Number(payment.amount)
                        : calculated
                      ).toFixed(2)}
                      className={field}
                    />
                  </label>
                </div>
                <div className="flex gap-3">
                  <Button type="submit" color="primary" isDisabled={pending}>
                    {editing ? "Save" : "Confirm"}
                  </Button>
                  {editing && (
                    <Button
                      type="button"
                      variant="light"
                      isDisabled={pending}
                      onPress={() => setEditing(false)}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <>
                <p className="text-sm text-default-500">
                  You confirmed this amount.
                  {payment &&
                    Number(payment.amount) !== calculated &&
                    ` The week adds up to ${formatUsd(calculated)}.`}
                </p>
                <Button
                  variant="flat"
                  className="self-start"
                  onPress={() => setEditing(true)}
                >
                  Change
                </Button>
              </>
            )}
          </section>
        )}
        <section className={card} aria-labelledby="bonus-heading">
          <h2 id="bonus-heading" className="font-semibold">
            Bonuses
          </h2>
          {bonuses.length > 0 && (
            <ul className="flex flex-col gap-1">
              {bonuses.map((bonus) => (
                <li
                  key={bonus.id}
                  className="flex flex-wrap items-center gap-x-3 text-sm"
                >
                  <span className="min-w-0 basis-full break-words sm:flex-1 sm:basis-0">
                    {bonus.name}
                  </span>
                  <select
                    aria-label={`Day for ${bonus.name}`}
                    className="h-9 min-w-0 flex-1 rounded-lg bg-default-100 px-2 text-base text-foreground sm:flex-none sm:text-sm"
                    value={bonus.bonus_date ?? ""}
                    disabled={pending}
                    onChange={(event) => {
                      const date = event.target.value;
                      run(() => setBonusDate(bonus.id, date));
                    }}
                  >
                    <DayOptions weekStart={weekStart} />
                  </select>
                  <span>{formatUsd(bonus.amount)}</span>
                  <Button
                    isIconOnly
                    size="sm"
                    color="danger"
                    variant="light"
                    aria-label={`Remove ${bonus.name}`}
                    isDisabled={pending}
                    onPress={() => run(() => deleteBonus(bonus.id))}
                  >
                    <Trash2 aria-hidden="true" size={16} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={handleBonus} className="flex flex-col gap-3">
            <input type="hidden" name="week_start" value={weekStart} />
            <div className="flex gap-3">
              <label className="flex-1 text-sm">
                Name
                <input
                  type="text"
                  name="name"
                  required
                  maxLength={100}
                  placeholder="Holiday bonus"
                  className={field}
                />
              </label>
              <label className="flex-1 text-sm">
                Amount
                <input
                  type="number"
                  name="amount"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  required
                  className={field}
                />
              </label>
            </div>
            <label className="text-sm">
              Day
              <select name="bonus_date" className={field}>
                <DayOptions weekStart={weekStart} />
              </select>
            </label>
            <Button
              type="submit"
              variant="flat"
              className="self-start"
              isDisabled={pending}
            >
              Add bonus
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
