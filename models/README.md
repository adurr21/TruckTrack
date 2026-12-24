# Text recognition models

These files are used when importing a pay sheet. `scripts/copy-ocr-assets.mjs` copies them to `public/ocr`, and they run in the user's browser.

| File                      | Purpose                       | SHA-256                                                            |
| ------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| `PP-OCRv6_det_small.onnx` | Finds lines of text on a page | `090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f` |
| `PP-OCRv6_rec_small.onnx` | Reads one line of text        | `6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884` |

They are PP-OCRv6 models from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), copyright Baidu and the PaddleOCR authors, converted to ONNX and distributed by [RapidOCR](https://github.com/RapidAI/RapidOCR) in its `rapidocr` 3.10.1 Python package. They are unmodified and licensed under Apache-2.0 (see `LICENSE`).
