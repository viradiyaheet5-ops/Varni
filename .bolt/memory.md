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
- Recurring pattern: list/detail pages with date grouping and expandable detail panels (Audit Trail also has a module-type filter).
- Varni logo asset on loading states (centered logo + teal spinner ring + "Varni Insurance" label), splash screen, and auth header.
- `SecurityAdvisor` in-app panel surfaces Supabase security findings.
- AI errors shown as plain-language, actionable messages (quota, invalid key, model unavailable, outages) — not raw dumps.
- Bulk-management UX pattern (Customers & Policies): checkbox multi-select with "select all on page", selection-count action bar (Export / Archive / Assign agent / Move to trash), confirmation before destructive actions, Trash tab with Restore / Delete forever tabs.
- Lists: instant client-side search + filter (no reloads), saved-filter chips, reset-all button, pagination (25/page) with record count.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage: splash-sound mute preference, saved filters.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles`, `claims` + `claim_events`, `documents`, family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket `customer-documents`; 1-hour signed URLs; deletion removes file + record; claims attachments use same bucket.
- Auth: Supabase email/password, session persistence; sign-in required.
- RLS on all 28 public tables + 10 storage tables; owner-scoped via `agent_id`, child records verify parent ownership. `profiles.role` exists (at least `manager`); Security Advisor reports zero findings.
- Sensitive SECURITY DEFINER functions wrapped by role-checking edge functions (e.g., `security-audit` gating `public.security_audit()` for `profiles.role = 'manager'`).
- `audit_logs` covers bulk Excel imports, security ops, AI advisor actions, WhatsApp sends. Audit Trail export is manager-only.
- **Gemini integration:** AI Advisor, AI Business Assistant, Document Scanner edge functions share one centralized model config defaulting to `gemini-3.5-flash-lite`, overridable via single `GEMINI_MODEL` secret. `GEMINI_API_KEY` only in Edge Function secrets — never frontend. Meaningful error handling for quota/key/model/outage cases.
- Inspection-only sessions: user forbade changes/disconnections/migrations unless explicitly asked — preserve on similar requests.
- **Bulk management (done):** soft delete with Trash/recovery; hard delete blocked for customers with linked policies (dependency screen lists each customer + policy count with safe options). Bulk ops: delete→trash, archive, assign agent, export selected or full filtered set as CSV/Excel. Commission totals in filters sourced from real commission records; vehicle-type filter matches via vehicle records.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, Agent (Code Details), creation date; Customers by name, city, creation date. Filters combine renewal month/year, Upcoming/Overdue/Renewed, Life/Health, Two/Four Wheeler, insurer, agent, HASTAK, Fresh/Port/Renew, premium & commission ranges.
- "Renewal Due Date" label fixes applied in policy form, renewals list, policy table, renewal messages, dashboard card.
- Migration engine/export TS errors fixed; test date generator uses days 13–24 (day-first convention); 54/54 engine tests pass; typecheck + production build succeed.

## Open questions & assumptions

- Exact Supabase project name/reference unknown in-session; stored in `VITE_SUPABASE_URL`.
- Live Gemini end-to-end verification pending user testing (sandbox can't expose URL or `GEMINI_API_KEY`).
- Agent assignment dropdown currently shows only the single signed-in agent; will populate automatically as more agent accounts exist (RLS unchanged).
- Minor hardening: `claims`, `import_jobs`, `import_mapping_templates` retain anonymous-role grants; RLS prevents exposure.
- Whether other SECURITY DEFINER functions should follow the edge-function gatekeeper pattern is unconfirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color/typography direction beyond inferred teal accent and `.bolt/prompt` defaults.
- Whether archived records need separate views/permissions beyond archive flag is undecided.