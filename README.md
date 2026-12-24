# TruckTrack

TruckTrack is a Next.js application for recording trucking settlements, protected by Supabase Auth and Postgres RLS.

## Local setup

Use Node.js 24 (22.13 or newer also works). Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_SITE_URL` (usually `http://localhost:3000`). Install and verify with:

```sh
npm ci
npm run verify
```

Start development with `npm run dev`. The app expects `public.users` and `public.settlements` to be created by the migration in `supabase/migrations/`.

## Supabase configuration

Apply migrations with the Supabase CLI or dashboard. Both public tables must remain protected by RLS. Authenticated users may access only rows whose `user_id` (or profile `id`) equals `auth.uid()`. The profile trigger creates `public.users` rows from `auth.users` metadata, so signup must not insert a nullable or client-selected profile id.

Because new Supabase projects may not expose tables to the Data API automatically, the migration includes explicit grants for `authenticated` and `service_role`. Configure the production site URL and exact `/auth/callback` redirect URL in Supabase Auth. Add only the preview URL patterns your deployment needs; never use an arbitrary request origin.

## Importing pay sheets

**Import Pay Sheet** on the dashboard reads a scanned pay sheet PDF in the browser with pdf.js and Tesseract. It fills in the printed values: pay sheet number, payroll date, to, from and trailer number. The handwritten pro number is typed in next to a picture of the table, and the truck number starts from the last entry. A trailer with a total weight of 0 gets the pro number `Empty`. Back-to-back pages for the same trip share the first page's pay sheet number.

Handwriting can optionally be read by a vision model you host yourself with [Ollama](https://ollama.com). Run `ollama pull qwen3-vl:8b-instruct` (or `qwen3-vl:4b-instruct` on a smaller machine) and set `OLLAMA_URL`, for example `http://localhost:11434`, or `http://host.docker.internal:11434` when TruckTrack runs in Docker Desktop on the same machine. The signed-in user's browser sends the handwritten part of the page to TruckTrack, which passes it to Ollama. Set `OLLAMA_MODEL` to use another vision model. Without `OLLAMA_URL`, the scan never leaves the browser. Do not expose Ollama to the internet, because it has no login.

`npm run dev` and `npm run build` copy the reader's files from `node_modules` to `public/ocr`, which is not committed. Never commit a real pay sheet as a test file, because it carries a name and signature.

## Database types and tests

With a linked local Supabase project, regenerate types with `npm run types:generate`. Review the generated file before committing it. SQL policy checks live in `supabase/tests/rls.sql`; the application unit tests cover redirect validation, CSV escaping, and input contracts.

The standard gate is `npm run verify`, which runs TypeScript, ESLint, Prettier, Vitest, and the production build. CI runs the same command on Node 24.

## Recovery smoke test

In a preview or local deployment, verify: signup with email confirmation enabled, the confirmation callback, sign-in, password reset, reset-password completion, settlement creation, CSV export, pagination, and deletion of the final row. Confirm that malformed or external `redirect_to` values land on `/protected` and that a second user cannot read or mutate the first user's settlements.

The existing `dollie_num` column name is retained for compatibility. A future rename to `dolly_num` requires a migration, regenerated types, and an export/import compatibility decision.
