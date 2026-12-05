# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents (brand: Varni / Varni Insurance).
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import/migration, audit trail, AI features.
- React + TypeScript + Supabase (vite-react template). Supabase client in `src/lib/supabase.ts` via `VITE_SUPABASE_URL` / anon key. Live project: 28 tables, real FKs, live data; project URL not exposed in sandbox.

## Brand personality & voice

- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first, production-grade UI (per `.bolt/prompt`); Tailwind CSS, lucide-react icons, React hooks, `@/` path alias.
- Sidebar navigation with route sections including a "Business" section.
- Recurring pattern: list/detail pages with date grouping and expandable detail panels (also used by Audit Trail, with a module-type filter).
- Varni logo asset used on loading states (centered logo + teal spinner ring + "Varni Insurance" label), splash screen, and auth header.
- `SecurityAdvisor` in-app panel surfaces Supabase security findings.
- AI errors should be shown as plain-language, actionable messages (quota, invalid key, model unavailable, outages) — not raw error dumps.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage: splash-sound mute preference.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles`, `claims` + `claim_events`, `documents`, family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket `customer-documents`; 1-hour signed URLs; deletion removes file + record; claims attachments use same bucket.
- Auth: Supabase email/password, session persistence; sign-in required.
- RLS on all 28 public tables + 10 storage tables; owner-scoped via `agent_id`, child records verify parent ownership. `profiles.role` exists (at least `manager`); Security Advisor reports zero findings.
- Established pattern: sensitive SECURITY DEFINER functions wrapped by role-checking edge functions (e.g., `security-audit` gating `public.security_audit()` for `profiles.role = 'manager'`).
- `audit_logs` covers bulk Excel imports, security ops, AI advisor actions, WhatsApp sends. Audit Trail export is manager-only.
- **Gemini integration (fixed):** AI Advisor, AI Business Assistant, and Document Scanner edge functions previously hardcoded `gemini-2.5-flash` / `gemini-1.5-flash` (causing 404s). Now share one centralized model config defaulting to `gemini-3.5-flash-lite`; overridable via a single `GEMINI_MODEL` secret in Supabase. `GEMINI_API_KEY` lives only in Edge Function secrets — never in frontend code (verified by codebase search). Prompts, CRM data access, RLS, and audit logging untouched by the change.
- Meaningful error handling added to AI edge functions: quota limits, invalid/unauthorized key, model unavailable, service outages.
- Inspection-only sessions: user forbade changes/disconnections/migrations unless explicitly asked — preserve on similar requests.
- Migration engine/export TypeScript errors fully fixed; test date generator fixed to include days 13–24 (provable day-first convention); 41/41 engine tests pass; production build succeeds.

## Open questions & assumptions

- Exact Supabase project name/reference unknown in-session; stored in `VITE_SUPABASE_URL`.
- Live Gemini request could NOT be fired from sandbox (no URL exposure, no `GEMINI_API_KEY`). Deployments succeeded and per-function status checks report the new model; live end-to-end verification pending user testing via AI Business Assistant (e.g., "How many active policies do I have?").
- Minor hardening: `claims`, `import_jobs`, `import_mapping_templates` retain anonymous-role grants; RLS prevents exposure.
- Whether other SECURITY DEFINER functions should follow the edge-function gatekeeper pattern is unconfirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color/typography direction beyond inferred teal accent and `.bolt/prompt` defaults.