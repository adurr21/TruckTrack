import {
  linesToText,
  readHandwriting,
  type Handwriting,
} from "@/lib/handwriting";
import { parsePaySheetText, type ScannedPage } from "@/lib/pay-sheet-scan";
import type { TextLine } from "@/lib/text-recognition";
import type {
  RecognitionRequest,
  RecognitionResponse,
} from "@/utils/text-recognition.worker";

const MAX_PAGES = 20;
const OCR_PAGE_WIDTH = 1800;

export type PaySheetPage = {
  fileName: string;
  pageNumber: number;
  scan: ScannedPage | null;
  handwriting: Handwriting;
  /** Object URL of the whole page. */
  imageUrl: string;
  /** Object URL of the handwritten part, or of the whole page if not found. */
  handwritingUrl: string;
};

class PaySheetPdfError extends Error {}

function toObjectUrl(canvas: HTMLCanvasElement) {
  return new Promise<string>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(URL.createObjectURL(blob))
          : reject(new Error("Could not create a page image.")),
      "image/jpeg",
      0.85,
    ),
  );
}

function recognize(worker: Worker, image: ImageData) {
  return new Promise<TextLine[]>((resolve, reject) => {
    const fail = () => reject(new Error("The page could not be read."));
    worker.onerror = fail;
    worker.onmessage = (event: MessageEvent<RecognitionResponse>) =>
      event.data.lines ? resolve(event.data.lines) : fail();
    const request: RecognitionRequest = {
      image: { data: image.data, width: image.width, height: image.height },
    };
    worker.postMessage(request, [image.data.buffer]);
  });
}

async function cropHandwriting(canvas: HTMLCanvasElement, lines: TextLine[]) {
  const top = lines.find((line) => /DEPART\s*DATE|TRUCK\s*NO/i.test(line.text));
  if (!top) return null;
  const foot = lines.find(
    (line) =>
      line.y0 > top.y1 && /^\W*(DESTINATION|PAY\s*SHEET)\b/i.test(line.text),
  );
  const margin = canvas.height * 0.02;
  const y0 = Math.max(0, top.y0 - margin);
  const y1 = foot ? foot.y0 : canvas.height;
  const crop = document.createElement("canvas");
  crop.width = canvas.width;
  crop.height = Math.round(y1 - y0);
  crop.getContext("2d")!.drawImage(canvas, 0, -Math.round(y0));
  return toObjectUrl(crop);
}

export function releasePages(pages: PaySheetPage[]) {
  for (const page of pages) {
    URL.revokeObjectURL(page.imageUrl);
    URL.revokeObjectURL(page.handwritingUrl);
  }
}

const createReader = () =>
  new Worker(new URL("./text-recognition.worker.ts", import.meta.url), {
    type: "module",
  });

type PageProgress = (page: number, total: number) => void;

async function readPdf(
  file: File,
  worker: Worker,
  signal: AbortSignal,
  onProgress: PageProgress,
): Promise<PaySheetPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = `${window.location.origin}/ocr`;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}/pdf.worker.min.mjs`;

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: `${assets}/wasm/`,
  });
  const pages: PaySheetPage[] = [];
  try {
    const pdf = await loadingTask.promise.catch(() => {
      throw new PaySheetPdfError(
        "That file could not be opened. Choose a PDF without a password.",
      );
    });
    if (pdf.numPages > MAX_PAGES)
      throw new PaySheetPdfError(
        `That PDF has ${pdf.numPages} pages. Import up to ${MAX_PAGES} at a time.`,
      );
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted();
      onProgress(number, pdf.numPages);
      const pdfPage = await pdf.getPage(number);
      const scale = OCR_PAGE_WIDTH / pdfPage.getViewport({ scale: 1 }).width;
      const viewport = pdfPage.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await pdfPage.render({ canvas, viewport }).promise;
      const lines = await recognize(
        worker,
        canvas
          .getContext("2d")!
          .getImageData(0, 0, canvas.width, canvas.height),
      );
      const imageUrl = await toObjectUrl(canvas);
      pages.push({
        fileName: file.name,
        pageNumber: number,
        scan: parsePaySheetText(linesToText(lines)),
        handwriting: readHandwriting(lines),
        imageUrl,
        handwritingUrl: (await cropHandwriting(canvas, lines)) ?? imageUrl,
      });
      // Phones limit total canvas memory, so give it back before the next page.
      canvas.width = canvas.height = 0;
    }
    if (!pages.some((page) => page.scan))
      throw new PaySheetPdfError(
        "No pay sheet was found. Check that the scan is upright and in focus.",
      );
    return pages;
  } catch (error) {
    releasePages(pages);
    throw error;
  } finally {
    await loadingTask.destroy();
  }
}

export type PdfFailure = { fileName: string; message: string };

/**
 * Reads scanned pay sheets in the browser. The files never leave the device.
 * A PDF that can't be read is reported, and does not stop the others.
 */
export async function readPaySheetPdfs(
  files: File[],
  signal: AbortSignal,
  onProgress: (file: number, page: number, pages: number) => void,
): Promise<{ pages: PaySheetPage[]; failures: PdfFailure[] }> {
  const pages: PaySheetPage[] = [];
  const failures: PdfFailure[] = [];
  // Loading the models is slow, so every file shares one reader.
  let worker = createReader();
  try {
    for (const [index, file] of files.entries()) {
      try {
        pages.push(
          ...(await readPdf(file, worker, signal, (page, total) =>
            onProgress(index + 1, page, total),
          )),
        );
      } catch (error) {
        signal.throwIfAborted();
        const expected = error instanceof PaySheetPdfError;
        failures.push({
          fileName: file.name,
          message: expected
            ? error.message
            : "It could not be read. Check your connection and try again.",
        });
        if (!expected) {
          console.error("Reading a pay sheet failed", error);
          worker.terminate();
          worker = createReader();
        }
      }
    }
    return { pages, failures };
  } catch (error) {
    releasePages(pages);
    throw error;
  } finally {
    worker.terminate();
  }
}
