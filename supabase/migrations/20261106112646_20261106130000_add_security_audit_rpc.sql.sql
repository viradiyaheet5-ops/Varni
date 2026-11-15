/*
# Add security audit RPC for dashboard monitoring

## Purpose
Provides a SECURITY DEFINER function that reads PostgreSQL system catalogs to
report the current RLS posture, table grants, and policy definitions for every
table in the public schema. This powers a security advisor widget on the admin
dashboard so agents can continuously monitor that RLS is enabled, anon is
revoked, and policies are intact.

The function is read-only — it queries catalogs and returns JSON. It cannot
modify policies, grants, or data.

## New function
- `public.security_audit()` — SECURITY DEFINER, returns JSONB.
  Returns: { tables: [...], generated_at: timestamp }
  Each table entry: { name, rls_enabled, anon_grants[], authenticated_grants[], policies: [...] }
  Each policy entry: { name, command, roles[], using, with_check }

## Security
- SECURITY DEFINER so it can read pg_policy / pg_class / information_schema
  catalogs that authenticated users cannot access directly.
- search_path locked to 'public, pg_temp' (prevents search_path injection).
- EXECUTE revoked from PUBLIC and anon; granted to authenticated only.
- The function body is purely SELECT — no writes, no DDL, no side effects.

## Important notes
1. No existing tables, columns, or data are modified.
2. Safe to re-run (CREATE OR REPLACE + idempotent grants).
3. The function returns only public-schema tables (the app's data tables).
*/

CREATE OR REPLACE FUNCTION public.security_audit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  t_rec RECORD;
  p_rec RECORD;
  tables_arr jsonb := '[]'::jsonb;
  policies_arr jsonb;
  anon_grants text[];
  auth_grants text[];
  pol_roles text[];
  pol_cmd text;
  table_entry jsonb;
  policy_entry jsonb;
BEGIN
  FOR t_rec IN
    SELECT c.oid AS table_oid, c.relname, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    -- Gather anon grants
    SELECT array_agg(DISTINCT g.privilege_type ORDER BY g.privilege_type) INTO anon_grants
    FROM information_schema.role_table_grants g
    WHERE g.table_schema = 'public'
      AND g.table_name = t_rec.relname
      AND g.grantee = 'anon';

    -- Gather authenticated grants
    SELECT array_agg(DISTINCT g.privilege_type ORDER BY g.privilege_type) INTO auth_grants
    FROM information_schema.role_table_grants g
    WHERE g.table_schema = 'public'
      AND g.table_name = t_rec.relname
      AND g.grantee = 'authenticated';

    -- Gather policies
    policies_arr := '[]'::jsonb;
    FOR p_rec IN
      SELECT p.polname, p.polcmd, p.polqual, p.polwithcheck, p.polroles, p.polrelid
      FROM pg_policy p
      WHERE p.polrelid = t_rec.table_oid
      ORDER BY p.polname
    LOOP
      pol_cmd := CASE p_rec.polcmd
        WHEN 'r' THEN 'SELECT'
        WHEN 'a' THEN 'INSERT'
        WHEN 'w' THEN 'UPDATE'
        WHEN 'd' THEN 'DELETE'
        ELSE 'ALL'
      END;

      SELECT array_agg(rolname ORDER BY rolname) INTO pol_roles
      FROM pg_roles
      WHERE oid = ANY(p_rec.polroles);

      policy_entry := jsonb_build_object(
        'name', p_rec.polname,
        'command', pol_cmd,
        'roles', COALESCE(pol_roles, ARRAY[]::text[]),
        'using', pg_get_expr(p_rec.polqual, p_rec.polrelid),
        'with_check', pg_get_expr(p_rec.polwithcheck, p_rec.polrelid)
      );

      policies_arr := policies_arr || jsonb_build_array(policy_entry);
    END LOOP;

    table_entry := jsonb_build_object(
      'name', t_rec.relname,
      'rls_enabled', t_rec.relrowsecurity,
      'anon_grants', COALESCE(anon_grants, ARRAY[]::text[]),
      'authenticated_grants', COALESCE(auth_grants, ARRAY[]::text[]),
      'policies', policies_arr
    );

    tables_arr := tables_arr || jsonb_build_array(table_entry);
  END LOOP;

  RETURN jsonb_build_object(
    'generated_at', now()::timestamptz,
    'tables', tables_arr
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.security_audit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.security_audit() TO authenticated;
