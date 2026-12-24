-- Scanned pay sheets do not show the driver's pay, so it can be filled in later.
alter table public.settlements alter column pay drop not null;
