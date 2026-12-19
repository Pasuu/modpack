-- Admin-only snapshot of Postgres database and Supabase Storage object usage.

CREATE OR REPLACE FUNCTION public.get_admin_storage_usage()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, storage
AS $$
  WITH bucket_usage AS (
    SELECT
      b.id AS bucket_id,
      COUNT(o.id)::bigint AS object_count,
      COALESCE(SUM(COALESCE((o.metadata ->> 'size')::bigint, 0)), 0)::bigint AS size_bytes
    FROM storage.buckets AS b
    LEFT JOIN storage.objects AS o ON o.bucket_id = b.id
    GROUP BY b.id
  )
  SELECT jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'storage_bytes', COALESCE((SELECT SUM(size_bytes) FROM bucket_usage), 0),
    'object_count', COALESCE((SELECT SUM(object_count) FROM bucket_usage), 0),
    'buckets', COALESCE(
      (SELECT jsonb_agg(
        jsonb_build_object(
          'bucket_id', bucket_id,
          'object_count', object_count,
          'bytes', size_bytes
        ) ORDER BY size_bytes DESC
      ) FROM bucket_usage),
      '[]'::jsonb
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_admin_storage_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_storage_usage() TO service_role;
