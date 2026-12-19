-- Page view counters only. No IP address, account ID, or raw visit event is stored.

CREATE TABLE IF NOT EXISTS public.site_page_view_totals (
  page_path text PRIMARY KEY,
  total_views bigint NOT NULL DEFAULT 0 CHECK (total_views >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_page_view_totals_allowed_path CHECK (
    page_path IN ('/', '/index.html', '/modpacks.html', '/pack.html', '/submit.html',
      '/my-submissions.html', '/favorites.html', '/updates.html', '/disclaimer.html')
  )
);

CREATE TABLE IF NOT EXISTS public.site_daily_page_views (
  view_date date NOT NULL,
  page_path text NOT NULL,
  view_count bigint NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  PRIMARY KEY (view_date, page_path),
  CONSTRAINT site_daily_page_views_allowed_path CHECK (
    page_path IN ('/', '/index.html', '/modpacks.html', '/pack.html', '/submit.html',
      '/my-submissions.html', '/favorites.html', '/updates.html', '/disclaimer.html')
  )
);

ALTER TABLE public.site_page_view_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_daily_page_views ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.site_page_view_totals FROM anon, authenticated;
REVOKE ALL ON TABLE public.site_daily_page_views FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_page_view_totals TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_daily_page_views TO service_role;

CREATE OR REPLACE FUNCTION public.record_site_page_view(p_page_path text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today_utc date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF p_page_path NOT IN ('/', '/index.html', '/modpacks.html', '/pack.html', '/submit.html',
      '/my-submissions.html', '/favorites.html', '/updates.html', '/disclaimer.html') THEN
    RAISE EXCEPTION 'Invalid public page path';
  END IF;

  INSERT INTO public.site_page_view_totals (page_path, total_views, updated_at)
  VALUES (p_page_path, 1, now())
  ON CONFLICT (page_path) DO UPDATE
    SET total_views = public.site_page_view_totals.total_views + 1,
        updated_at = now();

  INSERT INTO public.site_daily_page_views (view_date, page_path, view_count)
  VALUES (today_utc, p_page_path, 1)
  ON CONFLICT (view_date, page_path) DO UPDATE
    SET view_count = public.site_daily_page_views.view_count + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.record_site_page_view(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_site_page_view(text) TO service_role;
