import { NextResponse } from "next/server";
import {
  HANDWRITING_PROMPT,
  HANDWRITING_SCHEMA,
  parseHandwriting,
} from "@/lib/handwriting";
import { getHandwritingConfig } from "@/utils/handwriting-model";
import { createClient } from "@/utils/supabase/server";

export const maxDuration = 300;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 180_000;

const fail = (status: number, error: string) =>
  NextResponse.json({ error }, { status });

/** Takes a JPEG of the handwritten part of a pay sheet and returns its values. */
export async function POST(request: Request) {
  const config = getHandwritingConfig();
  if (!config) return fail(404, "Handwriting reading is not set up.");

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail(401, "Sign in first.");

  if (request.headers.get("content-type") !== "image/jpeg")
    return fail(415, "Send a JPEG image.");
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES)
    return fail(413, "The image is too large.");
  const image = Buffer.from(await request.arrayBuffer());
  if (!image.length || image.length > MAX_IMAGE_BYTES)
    return fail(413, "The image is empty or too large.");

  try {
    const response = await fetch(`${config.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model: config.model,
        stream: false,
        format: HANDWRITING_SCHEMA,
        options: { temperature: 0, num_predict: 1024 },
        messages: [
          {
            role: "user",
            content: HANDWRITING_PROMPT,
            images: [image.toString("base64")],
          },
        ],
      }),
    });
    if (!response.ok) {
      console.error(`Handwriting model returned ${response.status}`);
      return fail(502, "The handwriting model returned an error.");
    }
    const body = await response.json();
    const handwriting = parseHandwriting(body?.message?.content ?? "");
    return handwriting
      ? NextResponse.json(handwriting)
      : fail(502, "The handwriting model gave an unusable answer.");
  } catch (error) {
    console.error("Handwriting model request failed", error);
    return fail(502, "The handwriting model could not be reached.");
  }
}
