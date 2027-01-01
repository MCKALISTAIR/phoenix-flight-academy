-- The preview and the published site share this database. Each booking records
-- which kind of site created it, and payment code only settles a booking with a
-- payment of the same kind. Existing bookings count as real.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.bookings.is_test IS
  'True when a development or preview site created the booking. Such bookings accept test payments only; all others accept live payments only.';
