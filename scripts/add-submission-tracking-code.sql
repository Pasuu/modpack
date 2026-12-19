-- Run this once in the Supabase SQL Editor before deploying the query-code feature.
-- Existing submissions remain in place; they keep a NULL tracking_code_hash.

ALTER TABLE public.modpack_submissions
  ADD COLUMN IF NOT EXISTS tracking_code_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS modpack_submissions_tracking_code_hash_uidx
  ON public.modpack_submissions (tracking_code_hash)
  WHERE tracking_code_hash IS NOT NULL;

COMMENT ON COLUMN public.modpack_submissions.tracking_code_hash IS
  'SHA-256 hash of the one-time submission status lookup code. The raw code is only shown to the submitter.';
