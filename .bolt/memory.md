# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents.
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import, audit trail.
- Built on React + TypeScript + Supabase (vite-react template). Supabase client lives in `src/lib/supabase.ts` using env vars `VITE_SUPABASE_URL` / anon key.
- Verified connected to a live Supabase project: 28 tables, real foreign keys, live data (customers, policies, audit logs). Exact project reference/URL not exposed in sandbox; user must check Supabase dashboard.

## Brand personality & voice

- Brand name: **Varni** / **Varni Insurance**.
- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first layout; production-grade UI expected by default (per `.bolt/prompt`).
- Stack uses Tailwind CSS, lucide-react icons, React hooks, and the `@/` path alias for imports.
- Sidebar navigation groups routes into sections, including a "Business" section.
- List/detail pages use date grouping with expandable detail panels as a recurring pattern (Audit Trail page follows it too, with a module-type filter).
- Varni logo image in project assets appears across loading and auth surfaces: loading states show the logo centered with a teal spinner ring plus "Varni Insurance" label (not plain spinners); splash screen and auth page header also use it.
- A `SecurityAdvisor` UI panel exists in-app for surfacing Supabase security findings.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage used is a splash-screen sound mute preference.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles`, `claims` + `claim_events` (status history), `documents`, plus family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket **`customer-documents`**; metadata in `documents` table; viewing via 1-hour signed URLs; deletion removes both file and record. Claims page uses same bucket for attachments.
- Auth: Supabase email/password with session persistence and token refresh; app requires sign-in before showing data.
- RLS enabled on all 28 public tables and 10 storage tables; owner-scoped via `agent_id`, with child records verifying parent customer ownership. Storage policies restrict `customer-documents` to the owning agent.
- Supabase function `public.security_audit()` has `EXECUTE` revoked from `authenticated`; gated behind a server-side edge function (`security-audit`) that verifies caller and `profiles.role = 'manager'` before invoking with service role key. Established pattern: sensitive SECURITY DEFINER functions are wrapped by role-checking edge functions.
- `profiles.role` column exists (at least `manager` value). Security Advisor reports zero findings.
- `audit_logs` covers bulk Excel imports, security operations, AI advisor actions, WhatsApp sends. Audit Trail page export is manager-only; agents can view but not export.
- Inspection-only session: user explicitly forbade changes/disconnections/migrations; preserve this on similar requests.

## Open questions & assumptions

- Exact Supabase project name/reference unknown in-session; stored in `VITE_SUPABASE_URL`.
- Minor, unaddressed: `claims`, `import_jobs`, `import_mapping_templates` carry anonymous-role grants; RLS prevents exposure, but grants could be tightened.
- Whether other SECURITY DEFINER functions should follow the edge-function gatekeeper pattern is unconfirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color/typography direction beyond inferred teal accent and `.bolt/prompt` defaults.