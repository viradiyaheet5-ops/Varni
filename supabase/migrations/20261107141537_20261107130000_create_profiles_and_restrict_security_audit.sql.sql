/*
# Create profiles table with role column and restrict security_audit() to managers

## Summary
This migration introduces a `profiles` table that maps each auth user to a role
('manager' or 'agent'). It then adds a role check inside the `security_audit()`
function so that only users with `profiles.role = 'manager'` can execute it.

## Why
- The security_audit() function exposes the database's full security configuration
  (RLS status, policy expressions, grants). This should only be visible to managers.
- Previously, any authenticated user (agent or manager) could call it.
- There was no profiles table or role mechanism in the database.
- raw_user_meta_data is user-editable and unsafe for authorization.
- A dedicated profiles table with column-restricted UPDATE grants prevents users
  from changing their own role.

## New Tables
- `public.profiles`
  - `id` (uuid, PK, references auth.users(id) ON DELETE CASCADE)
  - `email` (text, not null)
  - `role` (text, not null, default 'agent', CHECK role IN ('manager', 'agent'))
  - `created_at` (timestamptz, default now())

## Security Changes
1. profiles table: RLS enabled, SELECT to authenticated, UPDATE(email only) to authenticated
   - Users can read their own profile row
   - Users can update only their own email — role column is NOT updatable by users
   - No INSERT/DELETE policies — rows are created by a SECURITY DEFINER trigger
   - service_role gets full CRUD for edge functions
2. handle_new_user() trigger function: SECURITY DEFINER, creates a profiles row
   with role='agent' on every new auth.users signup
   - EXECUTE revoked from PUBLIC and anon
3. security_audit() function: rewritten with a manager role check at the top
   - Queries public.profiles (schema-qualified) for the caller's role
   - Raises an exception if the role is not 'manager'
   - search_path remains 'public', 'pg_temp' (fixed, safe)
   - EXECUTE remains revoked from PUBLIC and anon, granted to authenticated
4. Trigger on_auth_user_created on auth.users AFTER INSERT

## Impact
- All existing users get a profiles row with role='agent' via a backfill DO block.
  No users are assigned 'manager' — that must be done explicitly by you.
- Agents calling security_audit() will get an error. The Security Advisor panel
  will show a "managers only" message instead of audit data.
- Managers (once assigned) will see the full audit as before.
- No changes to any of the 20 existing CRM tables, their RLS policies, or grants.
- No changes to edge functions.
*/

-- 1. Create profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'agent' CHECK (role IN ('manager', 'agent')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 3. Grants — column-restricted UPDATE so users cannot change their own role
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (email) ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO service_role;

-- 4. RLS policies
DROP POLICY IF EXISTS "select_own_profile" ON public.profiles;
CREATE POLICY "select_own_profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "update_own_profile_email" ON public.profiles;
CREATE POLICY "update_own_profile_email" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 5. Backfill profiles for existing auth users
DO $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  SELECT u.id, u.email, 'agent'
  FROM auth.users u
  WHERE NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = u.id
  );
END $$;

-- 6. Trigger function to auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (NEW.id, NEW.email, 'agent');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;

-- 7. Create the trigger (drop first for idempotency)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 8. Rewrite security_audit() with manager role check
CREATE OR REPLACE FUNCTION public.security_audit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  caller_role text;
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
  -- Verify caller is a manager
  SELECT p.role INTO caller_role
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF caller_role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Permission denied: security audit is restricted to managers';
  END IF;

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
$function$;

REVOKE EXECUTE ON FUNCTION public.security_audit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.security_audit() TO authenticated;
