"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { savePay } from "@/app/protected/dashboard/pay-sheet/actions";
import { formatUsd, parseAmount } from "@/lib/pay-sheet";
import type { Settlement } from "@/types/database";

/** A gross pay value that turns into an input when clicked. */
export default function PaySheetPayCell({
  row,
  label,
}: {
  row: Settlement;
  label: string;
}) {
  const saved = Number(row.pay ?? 0) === 0 ? "" : Number(row.pay).toFixed(2);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refocus, setRefocus] = useState(false);
  // Enter and the blur that follows it must not save twice.
  const busy = useRef(false);

  const close = (fromKeyboard: boolean) => {
    setRefocus(fromKeyboard);
    setError(null);
    setDraft(null);
  };

  const save = async (fromKeyboard: boolean) => {
    if (busy.current || draft === null) return;
    const value = draft.trim();
    if (value === saved) return close(fromKeyboard);
    if (value && parseAmount(value) === null)
      return setError("Enter an amount like 382 or 382.50.");

    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await savePay([row.sheet_id], value);
      if (result.error) setError(result.error);
      else close(fromKeyboard);
    } catch {
      setError("Could not save. Check your connection and try again.");
    }
    busy.current = false;
    setSaving(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void save(true);
    } else if (event.key === "Escape" && !busy.current) close(true);
  };

  if (draft === null)
    return (
      <button
        type="button"
        autoFocus={refocus}
        onClick={() => setDraft(saved)}
        className="block h-7 w-full cursor-text rounded px-1 text-right hover:bg-default-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="sr-only">Edit {label}: </span>
        {saved ? (
          formatUsd(Number(saved))
        ) : (
          <span className="sr-only">blank</span>
        )}
      </button>
    );

  return (
    <div>
      <input
        type="text"
        inputMode="decimal"
        autoFocus
        aria-label={label}
        aria-invalid={Boolean(error)}
        value={draft}
        readOnly={saving}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save(false)}
        onKeyDown={handleKeyDown}
        className={`h-7 w-full rounded bg-background px-1 text-right text-base text-foreground outline-none ring-2 ring-primary sm:text-sm ${saving ? "opacity-60" : ""}`}
      />
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
