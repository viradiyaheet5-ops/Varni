/*
# Server-side delete operations for Customers and Policies

1. Purpose
- Fixes permanent deletion so it runs as one atomic server-side statement
  (no partial deletes), while keeping Row Level Security fully in force.
- Adds a manager-only "Delete All" for policies and for customers.

2. New Functions (all SECURITY INVOKER — they run as the signed-in agent,
   so every DELETE is still filtered by the existing RLS policies:
   an agent can only ever delete their own rows)
- `delete_policies_by_ids(p_ids uuid[])` → integer
  Deletes exactly the given policy ids in a single atomic statement.
  Returns the number of rows actually deleted.
- `delete_customers_by_ids(p_ids uuid[])` → integer
  Deletes exactly the given customer ids in a single atomic statement.
  Linked policies, vehicles, documents, claims, etc. are removed by the
  database's existing ON DELETE CASCADE rules within the same statement.
- `delete_all_policies()` → integer
  Deletes ALL of the agent's policies. Customer profiles are retained
  (policy children become unlinked, per existing FK rules).
  Raises an error unless the caller's `profiles.role` is 'manager'
  (Primary Manager).
- `delete_all_customers()` → integer
  Deletes ALL of the agent's customers, including everything linked to
  them via cascade. Raises an error unless the caller is a Primary Manager.

3. Security
- Functions are SECURITY INVOKER: RLS on `policies`/`customers` applies to
  every delete; no service-role bypass is introduced.
- Execute privilege is revoked from PUBLIC and anon, granted to
  `authenticated` only.
- The manager check reads the caller's own `profiles` row (readable via the
  existing owner-scoped SELECT policy).

4. Notes
- Re-running a delete on already-deleted ids removes 0 rows, which makes
  duplicate/retried requests harmless.
- Single-statement deletes are atomic in Postgres: either every target row
  is deleted or none is.
*/

CREATE OR REPLACE FUNCTION public.delete_policies_by_ids(p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.policies WHERE id = ANY (p_ids);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_customers_by_ids(p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.customers WHERE id = ANY (p_ids);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_all_policies()
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'manager'
  ) THEN
    RAISE EXCEPTION 'Only the Primary Manager can delete all policies';
  END IF;
  DELETE FROM public.policies;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_all_customers()
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'manager'
  ) THEN
    RAISE EXCEPTION 'Only the Primary Manager can delete all customers';
  END IF;
  DELETE FROM public.customers;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_policies_by_ids(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_customers_by_ids(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_all_policies() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_all_customers() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.delete_policies_by_ids(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_customers_by_ids(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_all_policies() TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_all_customers() TO authenticated;
