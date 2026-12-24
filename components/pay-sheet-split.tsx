"use client";

import { type FormEvent, useState, useTransition } from "react";
import { Button } from "@heroui/react";
import { savePay } from "@/app/protected/dashboard/pay-sheet/actions";
import { formatUsd, parseAmount, splitAmount } from "@/lib/pay-sheet";
import type { Settlement } from "@/types/database";

/** Splits one total evenly over the selected rows. */
export default function PaySheetSplit({
  rows,
  onDone,
}: {
  rows: Settlement[];
  onDone: () => void;
}) {
  const [total, setTotal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const amount = parseAmount(total);
  const shares = amount === null ? [] : splitAmount(amount, rows.length);
  const low = shares[shares.length - 1];
  const replaces = rows.some((row) => Number(row.pay ?? 0) !== 0);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (amount === null) {
      setError("Enter a total like 382 or 382.50.");
      return;
    }
    startTransition(async () => {
      setError(null);
      try {
        const result = await savePay(
          rows.map((row) => row.sheet_id),
          total,
        );
        if (result.error) setError(result.error);
        else onDone();
      } catch {
        setError("Could not save. Check your connection and try again.");
      }
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Split a total"
      className="sticky bottom-4 z-10 flex flex-col gap-2 rounded-lg border border-default-300 bg-background p-4 shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">
          {rows.length} {rows.length === 1 ? "row" : "rows"} selected
        </span>
        <label className="flex items-center gap-2 text-sm">
          Total
          <input
            type="text"
            inputMode="decimal"
            value={total}
            onChange={(event) => setTotal(event.target.value)}
            placeholder="382.00"
            className="h-10 w-28 rounded-lg bg-default-100 px-3 text-right text-base text-foreground"
          />
        </label>
        <Button type="submit" color="primary" isDisabled={pending}>
          Split evenly
        </Button>
        <Button
          type="button"
          variant="light"
          isDisabled={pending}
          onPress={onDone}
        >
          Cancel
        </Button>
      </div>
      <p className="text-sm text-default-500" aria-live="polite">
        {shares.length > 0 &&
          (shares[0] === low
            ? `${formatUsd(low)} on each row. `
            : `${formatUsd(shares[0])} or ${formatUsd(low)} on each row, adding up to ${formatUsd(amount ?? 0)}. `)}
        {replaces && "This replaces the gross pay already on these rows."}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
