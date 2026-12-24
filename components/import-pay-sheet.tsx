"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Input, Progress } from "@heroui/react";
import { Upload } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import {
  readPaySheetPdfs,
  releasePages,
  type PaySheetPage,
  type PdfFailure,
} from "@/utils/read-pay-sheet-pdf";
import {
  buildTripDrafts,
  EMPTY_TRAILER,
  entryKey,
  findRepeats,
  sortTrips,
  tripToSettlements,
  type TrailerDraft,
  type TripDraft,
} from "@/lib/pay-sheet-scan";
import { applyHandwriting, combineHandwriting } from "@/lib/handwriting";
import {
  SETTLEMENT_FIELDS,
  toSettlementPayload,
  validateSettlement,
  type SettlementFormErrors,
} from "@/lib/settlement-form";

type Step = "choose" | "review" | "confirm";
type ReadingProgress = { message: string; percent: number };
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

// Dragged text and links are left alone, so they still work in the form.
const hasFiles = (transfer: DataTransfer | null) =>
  transfer?.types.includes("Files") ?? false;

export default function ImportPaySheet() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<PdfFailure[]>([]);
  const [pages, setPages] = useState<PaySheetPage[]>([]);
  const [trips, setTrips] = useState<TripDraft[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [duplicates, setDuplicates] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pagesRef = useRef<PaySheetPage[]>([]);
  const reading = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      reading.current?.abort();
      releasePages(pagesRef.current);
    };
  }, []);

  // A file dropped outside the box would open in the browser instead.
  useEffect(() => {
    const refuseFiles = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", refuseFiles);
    return () => window.removeEventListener("dragover", refuseFiles);
  }, []);

  const entries = trips.flatMap(tripToSettlements);
  const repeats = findRepeats(entries);
  const unreadPages = pages.filter((page) => !page.scan);
  const fileNames = new Set(pages.map((page) => page.fileName));

  const getUserId = async () => {
    const { data, error: authError } = await createClient().auth.getUser();
    if (authError || !data.user) {
      setError("You must be signed in to import a pay sheet.");
      return null;
    }
    return data.user.id;
  };

  const handleFiles = async (chosen: File[]) => {
    // Pages of one trip can be in separate files, so keep neighbors together.
    const files = chosen.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
    const controller = new AbortController();
    reading.current = controller;
    setError(null);
    setFailures([]);
    setProgress({
      message: `Opening the ${files.length === 1 ? "PDF" : "PDFs"}. The first import takes longer…`,
      percent: 0,
    });
    try {
      const userId = await getUserId();
      if (!userId) return;
      const read = await readPaySheetPdfs(
        files,
        controller.signal,
        (file, page, total) =>
          setProgress({
            message:
              files.length === 1
                ? `Reading page ${page} of ${total}…`
                : `Reading PDF ${file} of ${files.length}, page ${page} of ${total}…`,
            // A PDF's page count is unknown until it opens, so each PDF gets an
            // equal share of the bar.
            percent: ((file - 1 + (page - 1) / total) / files.length) * 100,
          }),
      );
      if (controller.signal.aborted) return releasePages(read.pages);
      pagesRef.current = read.pages;
      setFailures(read.failures);
      if (!read.pages.length) return;
      // If the truck number can't be read, start from the last one used.
      const { data: latest } = await createClient()
        .from("settlements")
        .select("truck_num")
        .eq("user_id", userId)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1);
      const drafts = buildTripDrafts(
        read.pages.map((page) => page.scan),
        latest?.[0]?.truck_num ?? "",
      );
      setPages(read.pages);
      setTrips(
        sortTrips(drafts).map((trip) =>
          applyHandwriting(
            trip,
            combineHandwriting(
              trip.pageIndexes.map((index) => read.pages[index].handwriting),
            ),
          ),
        ),
      );
      setShowErrors(false);
      setStep("review");
    } catch {
      if (!controller.signal.aborted)
        setError(
          "The import stopped. Check your connection and choose the files again.",
        );
    } finally {
      setProgress(null);
    }
  };

  const handleDragOver = (event: DragEvent) => {
    if (progress !== null || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };
  const handleDragLeave = (event: DragEvent) => {
    // Moving onto something inside the box is not leaving it.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      setDragging(false);
  };
  const handleDrop = (event: DragEvent) => {
    setDragging(false);
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (progress === null && files.length) void handleFiles(files);
  };

  const startOver = () => {
    releasePages(pagesRef.current);
    pagesRef.current = [];
    setPages([]);
    setTrips([]);
    setFailures([]);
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
            "Choose one or more scanned pay sheets. They are read on this device and are not uploaded."}
          {step === "review" &&
            "Step 1 of 2: check every value against the scan. Handwriting is easy to misread."}
          {step === "confirm" &&
            "Step 2 of 2: confirm these entries. You can still edit them after saving."}
        </p>
      </div>

      {step === "choose" && (
        <div
          className={`flex flex-col items-start gap-3 rounded-xl border-2 border-dashed p-6 ${
            dragging ? "border-primary bg-primary/10" : "border-default-300"
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <span className="font-medium">Pay sheet PDFs</span>
          <input
            ref={fileInput}
            id="pay-sheet-file"
            type="file"
            accept="application/pdf,.pdf"
            aria-label="Pay sheet PDFs"
            multiple
            className="hidden"
            disabled={progress !== null}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) void handleFiles(files);
            }}
          />
          <Button
            color="primary"
            isLoading={progress !== null}
            startContent={
              progress === null && <Upload aria-hidden="true" size={18} />
            }
            onPress={() => fileInput.current?.click()}
          >
            {progress === null ? "Choose PDFs" : "Reading"}
          </Button>
          {progress === null && (
            <p className="hidden text-sm text-foreground/70 pointer-fine:block">
              {dragging ? "Drop to import" : "Or drag them into this box."}
            </p>
          )}
          <p role="status" className="text-sm">
            {progress?.message}
          </p>
          {progress && (
            <Progress
              aria-label="Import progress"
              isIndeterminate={progress.percent === 0}
              showValueLabel={progress.percent > 0}
              value={progress.percent}
            />
          )}
        </div>
      )}

      {step !== "confirm" && failures.length > 0 && (
        <div role="alert" className="text-sm text-danger">
          <p>
            {failures.length === 1
              ? "1 PDF was not imported:"
              : `${failures.length} PDFs were not imported:`}
          </p>
          <ul className="list-disc pl-5">
            {failures.map(({ fileName, message }, index) => (
              <li key={index} className="break-words">
                {fileName}: {message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {step === "review" && (
        <>
          {unreadPages.length > 0 && (
            <p className="break-words text-sm text-warning">
              Not recognized as a pay sheet, so left out:{" "}
              {unreadPages
                .map((page) => `page ${page.pageNumber} of ${page.fileName}`)
                .join(", ")}
              .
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
                {fileNames.size > 1 && (
                  <h2 className="break-words font-medium">
                    {Array.from(
                      new Set(
                        trip.pageIndexes.map((index) => pages[index].fileName),
                      ),
                    ).join(", ")}
                  </h2>
                )}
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
          {repeats.includes(true) && (
            <p role="alert" className="text-sm text-warning">
              Some entries are in this import twice. Go back and remove the
              extra ones unless you want both.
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
                {repeats[index] && (
                  <p className="mt-2 text-sm text-warning">
                    Repeated in this import
                  </p>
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
              Choose other PDFs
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
