"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { createClient } from "@/utils/supabase/client";
import {
  readPaySheetPdf,
  releasePages,
  PaySheetPdfError,
  type PaySheetPage,
} from "@/utils/read-pay-sheet-pdf";
import {
  buildTripDrafts,
  EMPTY_TRAILER,
  tripToSettlements,
  type TrailerDraft,
  type TripDraft,
} from "@/lib/pay-sheet-scan";
import { applyHandwriting, type Handwriting } from "@/lib/handwriting";
import {
  SETTLEMENT_FIELDS,
  toSettlementPayload,
  validateSettlement,
  type SettlementFormErrors,
} from "@/lib/settlement-form";

type Step = "choose" | "review" | "confirm";
type TripField = Exclude<keyof TripDraft, "pageIndexes" | "trailers">;

const TRIP_FIELDS: Array<[TripField, string]> = [
  ["date", "Date"],
  ["paysheet_num", "Pay Sheet #"],
  ["to", "To"],
  ["from", "From"],
  ["truck_num", "Truck #"],
];
const TRAILER_FIELDS: Array<[keyof TrailerDraft, string]> = [
  ["trailer_num", "Trailer #"],
  ["pro_no", "Pro No"],
  ["dollie_num", "Dollie # (optional)"],
  ["pay", "Gross Pay (optional)"],
];

const entryKey = (row: { paysheet_num: string; trailer_num: string }) =>
  `${row.paysheet_num.trim()}|${row.trailer_num.trim().toUpperCase()}`;

async function readHandwriting(page: PaySheetPage): Promise<Handwriting> {
  const image = await (await fetch(page.handwritingUrl)).blob();
  const response = await fetch("/api/handwriting", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: image,
  });
  if (!response.ok) throw new Error("Handwriting could not be read.");
  return response.json();
}

export default function ImportPaySheet({
  readsHandwriting,
}: {
  readsHandwriting: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<PaySheetPage[]>([]);
  const [trips, setTrips] = useState<TripDraft[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [duplicates, setDuplicates] = useState<Set<string>>(new Set());
  const [handwritingFailed, setHandwritingFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pagesRef = useRef<PaySheetPage[]>([]);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      releasePages(pagesRef.current);
    };
  }, []);

  const entries = trips.flatMap(tripToSettlements);
  const unreadPages = pages.flatMap((page, index) =>
    page.scan ? [] : [index + 1],
  );

  const getUserId = async () => {
    const { data, error: authError } = await createClient().auth.getUser();
    if (authError || !data.user) {
      setError("You must be signed in to import a pay sheet.");
      return null;
    }
    return data.user.id;
  };

  const handleFile = async (file: File) => {
    setError(null);
    setProgress("Opening the PDF…");
    try {
      const userId = await getUserId();
      if (!userId) return;
      const read = await readPaySheetPdf(file, (page, total) =>
        setProgress(`Reading page ${page} of ${total}…`),
      );
      if (!mounted.current || !read.some((page) => page.scan)) {
        releasePages(read);
        setError(
          "No pay sheet was found in that PDF. Check that the scan is upright and in focus.",
        );
        return;
      }
      // The truck number is handwritten, so start from the last one used.
      const { data: latest } = await createClient()
        .from("settlements")
        .select("truck_num")
        .eq("user_id", userId)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1);
      pagesRef.current = read;
      setPages(read);
      const drafts = buildTripDrafts(
        read.map((page) => page.scan),
        latest?.[0]?.truck_num ?? "",
      );
      let failed = false;
      if (readsHandwriting) {
        setProgress("Reading the handwriting. This can take a few minutes…");
        // One at a time, because a self-hosted model runs one request at once.
        for (let index = 0; index < drafts.length; index++) {
          try {
            const page = read[drafts[index].pageIndexes[0]];
            drafts[index] = applyHandwriting(
              drafts[index],
              await readHandwriting(page),
            );
          } catch {
            failed = true;
            break;
          }
        }
        if (!mounted.current) return;
      }
      setHandwritingFailed(failed);
      setTrips(drafts);
      setShowErrors(false);
      setStep("review");
    } catch (caught) {
      setError(
        caught instanceof PaySheetPdfError
          ? caught.message
          : "The pay sheet could not be read. Check your connection and try again.",
      );
    } finally {
      setProgress(null);
    }
  };

  const startOver = () => {
    releasePages(pagesRef.current);
    pagesRef.current = [];
    setPages([]);
    setTrips([]);
    setError(null);
    setStep("choose");
  };

  const updateTrip = (index: number, change: Partial<TripDraft>) =>
    setTrips((current) =>
      current.map((trip, i) => (i === index ? { ...trip, ...change } : trip)),
    );
  const updateTrailer = (
    tripIndex: number,
    trailerIndex: number,
    change: Partial<TrailerDraft>,
  ) =>
    updateTrip(tripIndex, {
      trailers: trips[tripIndex].trailers.map((trailer, i) =>
        i === trailerIndex ? { ...trailer, ...change } : trailer,
      ),
    });
  const removeTrailer = (tripIndex: number, trailerIndex: number) =>
    setTrips((current) =>
      current.flatMap((trip, i) => {
        if (i !== tripIndex) return [trip];
        const trailers = trip.trailers.filter((_, j) => j !== trailerIndex);
        return trailers.length ? [{ ...trip, trailers }] : [];
      }),
    );

  const goToConfirm = async () => {
    setShowErrors(true);
    setError(null);
    if (
      entries.some((entry) => Object.keys(validateSettlement(entry)).length)
    ) {
      setError("Fill in the highlighted fields first.");
      return;
    }
    setBusy(true);
    try {
      const userId = await getUserId();
      if (!userId) return;
      const { data: saved, error: queryError } = await createClient()
        .from("settlements")
        .select("paysheet_num, trailer_num")
        .eq("user_id", userId)
        .in(
          "paysheet_num",
          entries.map((entry) => entry.paysheet_num.trim()),
        );
      if (queryError) {
        setError("Could not check for entries you already saved. Try again.");
        return;
      }
      setDuplicates(new Set(saved.map(entryKey)));
      setStep("confirm");
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const userId = await getUserId();
      if (!userId) return;
      // Rows from one insert would otherwise share a created_at, which is what
      // keeps the trailers of a day in order.
      const now = Date.now();
      const { error: insertError } = await createClient()
        .from("settlements")
        .insert(
          entries.map((entry, index) => ({
            ...toSettlementPayload(entry),
            user_id: userId,
            created_at: new Date(now + index).toISOString(),
          })),
        );
      if (insertError) {
        setError(`Nothing was saved. ${insertError.message}`);
        return;
      }
      router.push("/protected/dashboard");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const duplicateCount = entries.filter((entry) =>
    duplicates.has(entryKey(entry)),
  ).length;

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-6">
      <div>
        <h1 className="text-2xl font-semibold">Import Pay Sheet</h1>
        <p className="text-sm text-foreground/70">
          {step === "choose" &&
            (readsHandwriting
              ? "Choose a scanned pay sheet. The print is read on this device, and the handwriting by your own server."
              : "Choose a scanned pay sheet. It is read on this device and is not uploaded.")}
          {step === "review" &&
            (readsHandwriting && !handwritingFailed
              ? "Step 1 of 2: check every value against the scan. Handwriting is easy to misread."
              : "Step 1 of 2: check what was read, and type in the handwritten values.")}
          {step === "confirm" &&
            "Step 2 of 2: confirm these entries. You can still edit them after saving."}
        </p>
      </div>

      {step === "choose" && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-default-200 p-6">
          <label htmlFor="pay-sheet-file" className="font-medium">
            Pay sheet PDF
          </label>
          <input
            id="pay-sheet-file"
            type="file"
            accept="application/pdf,.pdf"
            className="max-w-full"
            disabled={progress !== null}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleFile(file);
            }}
          />
          <p role="status" className="text-sm">
            {progress}
          </p>
        </div>
      )}

      {step === "review" && (
        <>
          {handwritingFailed && (
            <p role="alert" className="text-sm text-warning">
              Some handwriting could not be read. Type it in from the scan.
            </p>
          )}
          {unreadPages.length > 0 && (
            <p className="text-sm text-warning">
              Not recognized as a pay sheet, so left out: page{" "}
              {unreadPages.join(", ")}.
            </p>
          )}
          {trips.map((trip, tripIndex) => {
            const rows = tripToSettlements(trip);
            const errors: SettlementFormErrors[] = showErrors
              ? rows.map(validateSettlement)
              : rows.map(() => ({}));
            const firstPage = pages[trip.pageIndexes[0]];
            return (
              <div
                key={trip.pageIndexes[0]}
                className="flex flex-col gap-4 rounded-xl border border-default-200 p-4"
              >
                <div className="overflow-x-auto rounded-lg border border-default-200">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                  <img
                    src={firstPage.handwritingUrl}
                    alt="Truck number and table from the scan"
                    className="w-full min-w-[600px]"
                  />
                </div>
                <a
                  href={firstPage.imageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="self-start text-sm underline"
                >
                  Open the full page
                </a>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {TRIP_FIELDS.map(([name, label]) => (
                    <Input
                      key={name}
                      type={name === "date" ? "date" : "text"}
                      label={label}
                      value={trip[name]}
                      onValueChange={(value) =>
                        updateTrip(tripIndex, { [name]: value })
                      }
                      description={
                        name === "truck_num" && trip.truck_num
                          ? "Check this against the scan."
                          : undefined
                      }
                      isInvalid={Boolean(errors[0]?.[name])}
                      errorMessage={errors[0]?.[name]}
                    />
                  ))}
                </div>
                {trip.trailers.map((trailer, trailerIndex) => (
                  <fieldset
                    key={trailerIndex}
                    className="flex flex-col gap-3 border-t border-default-200 pt-4"
                  >
                    <legend className="sr-only">
                      Trailer {trailerIndex + 1}
                    </legend>
                    <div className="flex items-center justify-between">
                      <span aria-hidden="true" className="font-medium">
                        Trailer {trailerIndex + 1}
                      </span>
                      <Button
                        size="sm"
                        variant="light"
                        color="danger"
                        aria-label={`Remove trailer ${trailerIndex + 1}`}
                        onPress={() => removeTrailer(tripIndex, trailerIndex)}
                      >
                        Remove
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {TRAILER_FIELDS.map(([name, label]) => (
                        <Input
                          key={name}
                          type={name === "pay" ? "number" : "text"}
                          step={name === "pay" ? "0.01" : undefined}
                          min={name === "pay" ? 0 : undefined}
                          label={label}
                          value={trailer[name]}
                          onValueChange={(value) =>
                            updateTrailer(tripIndex, trailerIndex, {
                              [name]: value,
                            })
                          }
                          isInvalid={Boolean(errors[trailerIndex]?.[name])}
                          errorMessage={errors[trailerIndex]?.[name]}
                        />
                      ))}
                    </div>
                  </fieldset>
                ))}
                <Button
                  size="sm"
                  variant="flat"
                  className="self-start"
                  onPress={() =>
                    updateTrip(tripIndex, {
                      trailers: [...trip.trailers, { ...EMPTY_TRAILER }],
                    })
                  }
                >
                  Add a trailer
                </Button>
              </div>
            );
          })}
        </>
      )}

      {step === "confirm" && (
        <>
          {duplicateCount > 0 && (
            <p role="alert" className="text-sm text-warning">
              {duplicateCount === 1
                ? "1 entry has"
                : `${duplicateCount} entries have`}{" "}
              the same pay sheet and trailer number as one you already saved.
              Saving will add a second copy.
            </p>
          )}
          <ul aria-label="Entries to save" className="flex flex-col gap-3">
            {entries.map((entry, index) => (
              <li
                key={index}
                className="rounded-xl border border-default-200 p-4"
              >
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {SETTLEMENT_FIELDS.map(([name, label]) => (
                    <div key={name}>
                      <dt className="text-sm text-default-500">{label}</dt>
                      <dd className="break-words font-medium">
                        {entry[name].trim() || "Blank"}
                      </dd>
                    </div>
                  ))}
                </dl>
                {duplicates.has(entryKey(entry)) && (
                  <p className="mt-2 text-sm text-warning">Already saved</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button as={Link} href="/protected/dashboard" variant="light">
          Cancel
        </Button>
        {step === "review" && (
          <>
            <Button variant="flat" onPress={startOver}>
              Choose another PDF
            </Button>
            <Button
              color="primary"
              isLoading={busy}
              isDisabled={!entries.length}
              onPress={goToConfirm}
            >
              Continue
            </Button>
          </>
        )}
        {step === "confirm" && (
          <>
            <Button
              variant="flat"
              isDisabled={busy}
              onPress={() => setStep("review")}
            >
              Back
            </Button>
            <Button color="primary" isLoading={busy} onPress={save}>
              Save{" "}
              {entries.length === 1 ? "1 Entry" : `${entries.length} Entries`}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
