import { describe, expect, it } from "vitest";
import {
  decodeLine,
  findBoxes,
  toLineInput,
  type Bitmap,
} from "@/lib/text-recognition";

describe("text recognition steps", () => {
  it("finds separate blocks of text and scales them to the page", () => {
    const [width, height] = [40, 20];
    const map = new Float32Array(width * height);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) map[y * width + x] = 0.9;
    };
    fill(4, 5, 14, 9);
    fill(24, 5, 34, 9);
    fill(20, 18, 21, 19); // A speck, too small to be text.
    const boxes = findBoxes(map, width, height, { width: 80, height: 40 });
    expect(boxes).toHaveLength(2);
    expect(boxes[0].x0).toBeLessThan(8);
    expect(boxes[0].x1).toBeGreaterThan(28);
    expect(boxes[0].x1).toBeLessThan(boxes[1].x0);
  });

  it("decodes characters, repeats and spaces", () => {
    const classes = 100;
    const space = classes - 1;
    const classOf: Record<string, number> = { O: 57, "3": 36, _: 0 };
    const steps = ["O", "O", "_", "3", "_", "3", " "].map((key) =>
      key === " " ? space : classOf[key],
    );
    steps.push(classOf.O);
    const scores = new Float32Array(steps.length * classes);
    steps.forEach((best, step) => (scores[step * classes + best] = 1));
    expect(decodeLine(scores, steps.length, classes)).toBe("O33 O");
  });

  it("scales a line to 48 pixels tall and pads short ones", () => {
    const image: Bitmap = {
      data: new Uint8ClampedArray(20 * 10 * 4).fill(255),
      width: 20,
      height: 10,
    };
    const input = toLineInput(image, { x0: 0, y0: 0, x1: 20, y1: 10 });
    expect(input).toMatchObject({ width: 320, height: 48 });
    expect(input.data[0]).toBe(1);
    expect(input.data[319]).toBe(0);
  });
});
