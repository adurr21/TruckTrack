import { parsePaySheetText, type ScannedPage } from "@/lib/pay-sheet-scan";

export const MAX_PAGES = 20;
const OCR_PAGE_WIDTH = 1800;

export type PaySheetPage = {
  scan: ScannedPage | null;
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

type Line = { text: string; bbox: { y0: number; y1: number } };

async function cropHandwriting(canvas: HTMLCanvasElement, lines: Line[]) {
  const top = lines.find((line) => /DEPART DATE|TRUCK NO/i.test(line.text));
  if (!top) return null;
  const foot = lines.find(
    (line) =>
      line.bbox.y0 > top.bbox.y1 &&
      /^\W*(DESTINATION|PAY SHEET)\b/i.test(line.text),
  );
  const margin = canvas.height * 0.02;
  const y0 = Math.max(0, top.bbox.y0 - margin);
  const y1 = foot ? foot.bbox.y0 : canvas.height;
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
  const [pdfjs, { createWorker }] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("tesseract.js"),
  ]);
  const assets = `${window.location.origin}/ocr`;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}/pdf.worker.min.mjs`;

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: `${assets}/wasm/`,
  });
  const pages: PaySheetPage[] = [];
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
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
    worker = await createWorker("eng", 1, {
      workerPath: `${assets}/worker.min.js`,
      corePath: assets,
      langPath: assets,
      workerBlobURL: false,
    });
    for (let number = 1; number <= pdf.numPages; number++) {
      onProgress(number, pdf.numPages);
      const pdfPage = await pdf.getPage(number);
      const scale = OCR_PAGE_WIDTH / pdfPage.getViewport({ scale: 1 }).width;
      const viewport = pdfPage.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await pdfPage.render({ canvas, viewport }).promise;
      const { data } = await worker.recognize(
        canvas,
        {},
        { text: true, blocks: true },
      );
      const lines = (data.blocks ?? []).flatMap((block) =>
        block.paragraphs.flatMap((paragraph) => paragraph.lines),
      );
      const imageUrl = await toObjectUrl(canvas);
      pages.push({
        scan: parsePaySheetText(data.text),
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
    await worker?.terminate();
    await loadingTask.destroy();
  }
}
