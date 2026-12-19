-- Community comments, update and issue reports, translation follow-up, and admin history.
-- Run in Supabase SQL Editor after confirming the tables are named as below.

ALTER TABLE public.modpacks
  ADD COLUMN IF NOT EXISTS upstream_version text,
  ADD COLUMN IF NOT EXISTS upstream_url text,
  ADD COLUMN IF NOT EXISTS upstream_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_checked_by text,
  ADD COLUMN IF NOT EXISTS translation_status text NOT NULL DEFAULT 'current',
  ADD COLUMN IF NOT EXISTS translation_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS translation_updated_version text,
  ADD COLUMN IF NOT EXISTS translation_updated_by text;

ALTER TABLE public.modpacks
  DROP CONSTRAINT IF EXISTS modpacks_translation_status_check;
ALTER TABLE public.modpacks
  ADD CONSTRAINT modpacks_translation_status_check
  CHECK (translation_status IN ('current', 'pending'));

UPDATE public.modpacks
SET translation_status = 'pending'
WHERE upstream_updated_at IS NOT NULL
  AND translation_updated_at IS NULL;

CREATE TABLE IF NOT EXISTS public.modpack_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  author_name text NOT NULL DEFAULT '玩家',
  content text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text
);

CREATE INDEX IF NOT EXISTS modpack_comments_public_idx
  ON public.modpack_comments (modpack_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.modpack_update_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  reporter_name text NOT NULL DEFAULT '玩家',
  reported_version text NOT NULL DEFAULT '',
  source_url text NOT NULL,
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text,
  admin_notes text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS modpack_update_reports_queue_idx
  ON public.modpack_update_reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.modpack_issue_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  reporter_name text NOT NULL DEFAULT '玩家',
  issue_type text NOT NULL CHECK (issue_type IN ('download_broken', 'file_mismatch', 'source_broken', 'other')),
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text,
  admin_notes text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS modpack_issue_reports_queue_idx
  ON public.modpack_issue_reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.modpack_translation_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  version text NOT NULL,
  file_name text NOT NULL DEFAULT '',
  file_size bigint CHECK (file_size IS NULL OR file_size >= 0),
  release_notes text NOT NULL DEFAULT '',
  has_hosted_file boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text
);

CREATE INDEX IF NOT EXISTS modpack_translation_releases_recent_idx
  ON public.modpack_translation_releases (modpack_id, created_at DESC);

INSERT INTO public.modpack_translation_releases
  (modpack_id, version, file_name, file_size, release_notes, has_hosted_file)
SELECT m.id::text, COALESCE(m.i18version, ''), '', NULL,
       '已登记的现有版本；旧文件不归档。',
       COALESCE(m.link->>'download', '') LIKE '%/storage/v1/object/public/%'
FROM public.modpacks AS m
WHERE COALESCE(m.i18version, '') <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.modpack_translation_releases AS r
    WHERE r.modpack_id = m.id::text AND r.version = COALESCE(m.i18version, '')
  );

CREATE TABLE IF NOT EXISTS public.modpack_compatibility_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  reporter_name text NOT NULL DEFAULT '玩家',
  game_version text NOT NULL,
  loader text NOT NULL,
  result text NOT NULL CHECK (result IN ('works', 'issues')),
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text
);

CREATE INDEX IF NOT EXISTS modpack_compatibility_reports_queue_idx
  ON public.modpack_compatibility_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS modpack_compatibility_reports_pack_idx
  ON public.modpack_compatibility_reports (modpack_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.modpack_change_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modpack_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('insert', 'update', 'delete', 'undo')),
  actor text NOT NULL DEFAULT 'admin',
  snapshot_before jsonb,
  snapshot_after jsonb,
  target_change_id uuid REFERENCES public.modpack_change_log(id),
  undone_at timestamptz,
  undone_by text,
  undo_blocked_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.modpack_change_log
  ADD COLUMN IF NOT EXISTS undo_blocked_reason text;

CREATE INDEX IF NOT EXISTS modpack_change_log_pack_idx
  ON public.modpack_change_log (modpack_id, created_at DESC);
CREATE INDEX IF NOT EXISTS modpack_change_log_recent_idx
  ON public.modpack_change_log (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS modpack_update_reports_one_pending_source_uidx
  ON public.modpack_update_reports (modpack_id, lower(trim(source_url)))
  WHERE status = 'pending';

ALTER TABLE public.modpack_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modpack_update_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modpack_issue_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modpack_translation_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modpack_compatibility_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modpack_change_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.modpack_comments FROM anon, authenticated;
REVOKE ALL ON TABLE public.modpack_update_reports FROM anon, authenticated;
REVOKE ALL ON TABLE public.modpack_issue_reports FROM anon, authenticated;
REVOKE ALL ON TABLE public.modpack_translation_releases FROM anon, authenticated;
REVOKE ALL ON TABLE public.modpack_compatibility_reports FROM anon, authenticated;
REVOKE ALL ON TABLE public.modpack_change_log FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_comments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_update_reports TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_issue_reports TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_translation_releases TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_compatibility_reports TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modpack_change_log TO service_role;

CREATE OR REPLACE FUNCTION public.approve_modpack_update_report(
  p_report_id uuid,
  p_reviewer text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  report_row public.modpack_update_reports%ROWTYPE;
  updated_rows integer;
BEGIN
  SELECT * INTO report_row
  FROM public.modpack_update_reports
  WHERE id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Update report not found';
  END IF;
  IF report_row.status <> 'pending' THEN
    RAISE EXCEPTION 'Update report is no longer pending';
  END IF;

  EXECUTE $sql$
    UPDATE public.modpacks
    SET upstream_version = COALESCE(NULLIF($1, ''), upstream_version),
        upstream_url = $2,
        upstream_updated_at = now(),
        last_checked_at = now(),
        last_checked_by = $4,
        translation_status = 'pending'
    WHERE id::text = $3
  $sql$
    USING report_row.reported_version, report_row.source_url, report_row.modpack_id, p_reviewer;
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  IF updated_rows = 0 THEN
    RAISE EXCEPTION 'Modpack for update report not found';
  END IF;

  UPDATE public.modpack_update_reports
  SET status = 'approved', reviewed_at = now(), reviewed_by = p_reviewer
  WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_modpack_update_report(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_modpack_update_report(uuid, text) TO service_role;
