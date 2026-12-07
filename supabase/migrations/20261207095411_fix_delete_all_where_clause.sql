/*
# Fix Delete All: never run an unfiltered DELETE

1. Problem
- `delete_all_policies()` / `delete_all_customers()` contained
  `DELETE FROM policies` / `DELETE FROM customers` with no WHERE clause.
  The database's unfiltered-DELETE protection rejects this with
  "DELETE requires a WHERE clause", so Delete All always failed.

2. Fix
- Both functions now delete with an explicit WHERE clause limited to the
  signed-in Primary Manager's own rows: `WHERE agent_id = auth.uid()`.
  This is enforced by the function itself AND by the existing RLS
  policies, so no other agent's data can ever be touched.
- Manager role check unchanged: raises before deleting anything if the
  caller's `profiles.role` is not 'manager'.

3. Scope of change
- `delete_all_policies()` — deletes only the caller's policies; customers kept.
- `delete_all_customers()` — deletes only the caller's customers; linked
  policies/vehicles/documents/etc. removed by the existing cascade rules
  in the same atomic statement.
- No other functions, tables, policies or grants are modified.
*/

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
  DELETE FROM public.policies WHERE agent_id = auth.uid();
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
  DELETE FROM public.customers WHERE agent_id = auth.uid();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_all_policies() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_all_customers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_all_policies() TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_all_customers() TO authenticated;
