const DEFAULT_MODEL = "qwen3-vl:8b-instruct";

/** The self-hosted Ollama server that reads handwriting, or null if not set. */
export function getHandwritingConfig() {
  const url = process.env.OLLAMA_URL?.trim().replace(/\/+$/, "");
  if (!url) return null;
  return { url, model: process.env.OLLAMA_MODEL?.trim() || DEFAULT_MODEL };
}
