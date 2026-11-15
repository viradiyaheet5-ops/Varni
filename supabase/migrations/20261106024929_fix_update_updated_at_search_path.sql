/*
# Fix mutable search_path on update_updated_at_column function

1. Security
- Sets a fixed search_path (public, pg_temp) on the update_updated_at_column() trigger function
- This closes the Supabase advisor warning "function_search_path_mutable"
- The function is used by updated_at triggers on all 8 tables
*/

ALTER FUNCTION public.update_updated_at_column() SET search_path = public, pg_temp;
