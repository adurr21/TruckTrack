// Copies the PDF and text-recognition files that the browser loads at runtime
// into public/ocr, so scans are read on the user's device with no CDN involved.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const modules = join(root, "node_modules");
const target = join(root, "public", "ocr");

const files = [
  ["pdfjs-dist/legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["pdfjs-dist/wasm", "wasm"],
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ...["lstm", "simd-lstm", "relaxedsimd-lstm"].map((build) => [
    `tesseract.js-core/tesseract-core-${build}.wasm.js`,
    `tesseract-core-${build}.wasm.js`,
  ]),
  [
    "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    "eng.traineddata.gz",
  ],
];

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const [from, to] of files) {
  cpSync(join(modules, from), join(target, to), { recursive: true });
}
