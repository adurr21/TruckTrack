/**
 * Image and text steps around the two PP-OCRv6 models: one finds the lines of
 * text on a page, the other reads a single line. Nothing here needs a browser.
 */

export type Bitmap = {
  /** RGBA bytes, as in ImageData. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
};
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type TextLine = Box & { text: string };

const DETECT_WIDTH = 1216;
const DETECT_MULTIPLE = 32;
const LINE_HEIGHT = 48;
const PIXEL_THRESHOLD = 0.3;
const BOX_THRESHOLD = 0.5;
const UNCLIP_RATIO = 1.6;
const MIN_BOX_SIDE = 3;

/** Scales part of an image into the BGR planes, from -1 to 1, that the models expect. */
export function toModelInput(
  image: Bitmap,
  box: Box,
  width: number,
  height: number,
) {
  const planeSize = width * height;
  const output = new Float32Array(3 * planeSize);
  const scaleX = (box.x1 - box.x0) / width;
  const scaleY = (box.y1 - box.y0) / height;
  const clamp = (value: number, max: number) =>
    Math.min(Math.max(value, 0), max);
  for (let y = 0; y < height; y++) {
    const sourceY = clamp(box.y0 + (y + 0.5) * scaleY - 0.5, image.height - 1);
    const top = Math.floor(sourceY);
    const bottom = Math.min(top + 1, image.height - 1);
    const fractionY = sourceY - top;
    for (let x = 0; x < width; x++) {
      const sourceX = clamp(box.x0 + (x + 0.5) * scaleX - 0.5, image.width - 1);
      const left = Math.floor(sourceX);
      const right = Math.min(left + 1, image.width - 1);
      const fractionX = sourceX - left;
      for (let channel = 0; channel < 3; channel++) {
        const at = (column: number, row: number) =>
          image.data[(row * image.width + column) * 4 + channel];
        const upper =
          at(left, top) * (1 - fractionX) + at(right, top) * fractionX;
        const lower =
          at(left, bottom) * (1 - fractionX) + at(right, bottom) * fractionX;
        const value = upper * (1 - fractionY) + lower * fractionY;
        output[(2 - channel) * planeSize + y * width + x] = value / 127.5 - 1;
      }
    }
  }
  return output;
}

export function detectionSize(image: Bitmap) {
  const scale = Math.min(1, DETECT_WIDTH / image.width);
  const round = (value: number) =>
    Math.max(1, Math.round((value * scale) / DETECT_MULTIPLE)) *
    DETECT_MULTIPLE;
  return { width: round(image.width), height: round(image.height) };
}

/** Turns the detector's map of text pixels into boxes on the original image. */
export function findBoxes(
  probabilities: Float32Array,
  width: number,
  height: number,
  image: { width: number; height: number },
): Box[] {
  const seen = new Uint8Array(width * height);
  const boxes: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || probabilities[start] <= PIXEL_THRESHOLD) continue;
    let [x0, y0, x1, y1] = [width, height, 0, 0];
    let total = 0;
    let count = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const index = stack.pop()!;
      const x = index % width;
      const y = (index - x) / width;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      total += probabilities[index];
      count++;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++)
        for (
          let nx = Math.max(0, x - 1);
          nx <= Math.min(width - 1, x + 1);
          nx++
        ) {
          const next = ny * width + nx;
          if (!seen[next] && probabilities[next] > PIXEL_THRESHOLD) {
            seen[next] = 1;
            stack.push(next);
          }
        }
    }
    const boxWidth = x1 - x0;
    const boxHeight = y1 - y0;
    if (Math.min(boxWidth, boxHeight) < MIN_BOX_SIDE) continue;
    if (total / count < BOX_THRESHOLD) continue;
    // The detector marks a shrunken core of each line, so grow it back.
    const grow =
      (boxWidth * boxHeight * UNCLIP_RATIO) / (2 * (boxWidth + boxHeight));
    boxes.push({
      x0: Math.max(0, ((x0 - grow) / width) * image.width),
      y0: Math.max(0, ((y0 - grow) / height) * image.height),
      x1: Math.min(image.width, ((x1 + grow) / width) * image.width),
      y1: Math.min(image.height, ((y1 + grow) / height) * image.height),
    });
  }
  return boxes;
}

export function lineSize(box: Box) {
  const ratio = (box.x1 - box.x0) / (box.y1 - box.y0);
  return {
    // The recognizer reads poorly below this width, so short words are padded.
    paddedWidth: Math.max(320, Math.ceil(LINE_HEIGHT * ratio)),
    width: Math.max(1, Math.ceil(LINE_HEIGHT * ratio)),
    height: LINE_HEIGHT,
  };
}

export function toLineInput(image: Bitmap, box: Box) {
  const { width, height, paddedWidth } = lineSize(box);
  const line = toModelInput(image, box, width, height);
  const padded = new Float32Array(3 * height * paddedWidth);
  for (let row = 0; row < 3 * height; row++)
    padded.set(
      line.subarray(row * width, (row + 1) * width),
      row * paddedWidth,
    );
  return { data: padded, width: paddedWidth, height };
}

// The model knows 18,000 characters, but pay sheets only use ASCII. Those are
// the first 94 classes after the blank, and a space is the last class.
const ASCII =
  "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BLANK = 0;

/** Reads the recognizer's scores: the best class per step, without repeats. */
export function decodeLine(
  scores: Float32Array,
  steps: number,
  classes: number,
) {
  let text = "";
  let previous = BLANK;
  for (let step = 0; step < steps; step++) {
    const row = step * classes;
    let best = classes - 1;
    for (let index = 0; index <= ASCII.length; index++)
      if (scores[row + index] > scores[row + best]) best = index;
    if (best !== previous && best !== BLANK)
      text += best === classes - 1 ? " " : ASCII[best - 1];
    previous = best;
  }
  return text.trim();
}
