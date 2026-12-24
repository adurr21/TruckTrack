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

export const MAX_PAGES = 20;
const OCR_PAGE_WIDTH = 1800;

export type PaySheetPage = {
  scan: ScannedPage | null;
  handwriting: Handwriting;
  /** Object URL of the whole page. */
  imageUrl: string;
  /** Object URL of the handwritten part, or of the whole page if not found. */
  handwritingUrl: string;
};

export class PaySheetPdfError extends Error {}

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

/** Reads a scanned pay sheet in the browser. The file never leaves the device. */
export async function readPaySheetPdf(
  file: File,
  onProgress: (page: number, total: number) => void,
): Promise<PaySheetPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = `${window.location.origin}/ocr`;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}/pdf.worker.min.mjs`;

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: `${assets}/wasm/`,
  });
  const pages: PaySheetPage[] = [];
  let worker: Worker | undefined;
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
    onProgress(1, pdf.numPages);
    worker = new Worker(
      new URL("./text-recognition.worker.ts", import.meta.url),
      { type: "module" },
    );
    for (let number = 1; number <= pdf.numPages; number++) {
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
        scan: parsePaySheetText(linesToText(lines)),
        handwriting: readHandwriting(lines),
        imageUrl,
        handwritingUrl: (await cropHandwriting(canvas, lines)) ?? imageUrl,
      });
      // Phones limit total canvas memory, so give it back before the next page.
      canvas.width = canvas.height = 0;
    }
    return pages;
  } catch (error) {
    releasePages(pages);
    throw error;
  } finally {
    worker?.terminate();
    await loadingTask.destroy();
  }
}
