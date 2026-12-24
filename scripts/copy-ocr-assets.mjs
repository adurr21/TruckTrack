// Copies the PDF and text-recognition files that the browser loads at runtime
// into public/ocr, so scans are read on the user's device with no CDN involved.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "public", "ocr");

const files = [
  [
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    "pdf.worker.min.mjs",
  ],
  ["node_modules/pdfjs-dist/wasm", "wasm"],
  ...["mjs", "wasm"].map((type) => [
    `node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.${type}`,
    `ort-wasm-simd-threaded.${type}`,
  ]),
  ["models/PP-OCRv6_det_small.onnx", "PP-OCRv6_det_small.onnx"],
  ["models/PP-OCRv6_rec_small.onnx", "PP-OCRv6_rec_small.onnx"],
];

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const [from, to] of files) {
  cpSync(join(root, from), join(target, to), { recursive: true });
}
