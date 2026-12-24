import * as ort from "onnxruntime-web/wasm";
import {
  decodeLine,
  detectionSize,
  findBoxes,
  toLineInput,
  toModelInput,
  type Bitmap,
  type TextLine,
} from "@/lib/text-recognition";

export type RecognitionRequest = { image: Bitmap };
export type RecognitionResponse =
  { lines: TextLine[]; error?: undefined } | { lines?: undefined; error: true };

type Sessions = { detect: ort.InferenceSession; read: ort.InferenceSession };
let sessions: Promise<Sessions> | undefined;

async function loadModels(): Promise<Sessions> {
  const assets = `${self.location.origin}/ocr/`;
  ort.env.wasm.wasmPaths = assets;
  // More threads need a cross-origin isolated page, which the app is not.
  ort.env.wasm.numThreads = 1;
  const detect = await ort.InferenceSession.create(
    `${assets}PP-OCRv6_det_small.onnx`,
  );
  const read = await ort.InferenceSession.create(
    `${assets}PP-OCRv6_rec_small.onnx`,
  );
  return { detect, read };
}

async function run(
  session: ort.InferenceSession,
  data: Float32Array,
  width: number,
  height: number,
) {
  const input = new ort.Tensor("float32", data, [1, 3, height, width]);
  const output = await session.run({ [session.inputNames[0]]: input });
  return output[session.outputNames[0]];
}

async function recognize(image: Bitmap): Promise<TextLine[]> {
  const { detect, read } = await (sessions ??= loadModels());
  const page = { x0: 0, y0: 0, x1: image.width, y1: image.height };
  const { width, height } = detectionSize(image);
  const map = await run(
    detect,
    toModelInput(image, page, width, height),
    width,
    height,
  );
  const boxes = findBoxes(map.data as Float32Array, width, height, image);
  const lines: TextLine[] = [];
  for (const box of boxes) {
    const line = toLineInput(image, box);
    const scores = await run(read, line.data, line.width, line.height);
    const [, steps, classes] = scores.dims;
    const text = decodeLine(scores.data as Float32Array, steps, classes);
    if (text) lines.push({ ...box, text });
  }
  return lines;
}

self.onmessage = async (event: MessageEvent<RecognitionRequest>) => {
  let response: RecognitionResponse;
  try {
    response = { lines: await recognize(event.data.image) };
  } catch (error) {
    console.error("Text recognition failed", error);
    response = { error: true };
  }
  self.postMessage(response);
};
