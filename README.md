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

The **Undo** button lists each user's last 20 changes from the past 30 days. Database triggers record them in `public.change_log`, so a new table with user data needs a `log_change` trigger and a key column in `undo_action` to be undoable.

Because new Supabase projects may not expose tables to the Data API automatically, the migration includes explicit grants for `authenticated` and `service_role`. Configure the production site URL and exact `/auth/callback` redirect URL in Supabase Auth. Add only the preview URL patterns your deployment needs; never use an arbitrary request origin.

## Importing pay sheets

**Import Pay Sheet** on the dashboard reads one or more scanned pay sheet PDFs, chosen or dragged in, in the browser, print and handwriting, with pdf.js and two small [PP-OCRv6 models](models/README.md) on ONNX Runtime. It needs no graphics card or extra server, and the scan is never uploaded. The first import downloads about 45 MB of reader files.

It fills in the pay sheet number, payroll date, to, from, truck, trailer, pro and dolly numbers. The user checks them against the scan, then confirms. The printed trailer number is used where there is one, and the % and AMOUNT columns match each table row to its trailer. A trailer with a total weight of 0 gets the pro number `Empty`. If the truck number can't be read, it starts from the last entry. Back-to-back pages for the same trip share the first page's pay sheet number.

`npm run dev` and `npm run build` copy the reader's files to `public/ocr`, which is not committed. Never commit a real pay sheet as a test file, because it carries a name and signature.

## Database types and tests

With a linked local Supabase project, regenerate types with `npm run types:generate`. Review the generated file before committing it. SQL policy checks live in `supabase/tests/rls.sql`; the application unit tests cover redirect validation, CSV escaping, and input contracts.

The standard gate is `npm run verify`, which runs TypeScript, ESLint, Prettier, Vitest, and the production build. CI runs the same command on Node 24.

## Recovery smoke test

In a preview or local deployment, verify: signup with email confirmation enabled, the confirmation callback, sign-in, password reset, reset-password completion, settlement creation, CSV export, pagination, and deletion of the final row. Confirm that malformed or external `redirect_to` values land on `/protected` and that a second user cannot read or mutate the first user's settlements.

The existing `dollie_num` column name is retained for compatibility. A future rename to `dolly_num` requires a migration, regenerated types, and an export/import compatibility decision.
