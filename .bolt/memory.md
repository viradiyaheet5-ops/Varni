# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents (brand: Varni / Varni Insurance).
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import/migration, audit trail, AI features.
- React + TypeScript + Supabase (vite-react template). Supabase client in `src/lib/supabase.ts` via `VITE_SUPABASE_URL` / anon key. Live project: 28 tables, real FKs, live data; project URL not exposed in sandbox.
- Intelligent Customer & Policy Scanner (done): AI Document Scanner upgraded to extract customer name, mobile, policy number, insurer, category, premium, sum insured, vehicle number, Renewal Due Date, agent; handles PDFs (base64 inline Gemini upload, not readAsText), photos, text.
- Blitz AI upgraded: answers from actual row-level policy data (due this month, next 7 days, overdue) with real commission totals — no longer summary-only.

## Brand personality & voice

- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first, production-grade UI (per `.bolt/prompt`); Tailwind CSS, lucide-react icons, React hooks, `@/` path alias.
- Sidebar navigation with route sections including a "Business" section.
- Recurring pattern: list/detail pages with date grouping and expandable detail panels (Audit Trail also has a module-type filter).
- Varni logo asset on loading states (centered logo + teal spinner ring + "Varni Insurance" label), splash screen, and auth header.
- `SecurityAdvisor` in-app panel surfaces Supabase security findings.
- AI errors shown as plain-language, actionable messages (quota, invalid key, model unavailable, outages) — not raw dumps.
- Scanner verification UX: editable field grid with confidence badges (green/amber/red), amber/red field highlight for uncertain values, warning banner for uncertain fields, corrections shown as original → suggested, edits persisted back to `document_scans.extracted`. Duplicate/matching confirm step before save.
- Bulk-management UX pattern (Customers & Policies): checkbox multi-select, selection-count action bar (Export / Archive / Assign agent / Move to trash), confirmation before destructive actions, Trash tab with Restore / Delete forever.
- Lists: instant client-side search + filter, saved-filter chips, reset-all button, pagination (25/page) with record count.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage: splash-sound mute preference, saved filters.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles`, `claims` + `claim_events`, `documents`, `document_scans` (raw extraction in `extracted`), family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket `customer-documents`; 1-hour signed URLs; claims attachments use same bucket.
- Auth: Supabase email/password, session persistence; sign-in required. RLS on all tables, owner-scoped via `agent_id`; child records verify parent ownership. `profiles.role` exists (at least `manager`).
- Sensitive SECURITY DEFINER functions gated by edge functions (e.g., `security-audit` for `role = 'manager'`).
- **Gemini integration:** AI Advisor, Blitz AI (ai-business-assistant), Document Scanner share one centralized model config defaulting to `gemini-3.5-flash-lite`, overridable via `GEMINI_MODEL` secret. `GEMINI_API_KEY` only in Edge Function secrets — never frontend.
- Scanner extraction contract: per-field `{value, confidence, original_text}` + `corrections` list (OCR/spelling/date-format/abbreviated-insurer normalizations); null when absent — never invent data. Never silently change customer/financial info.
- Scanner save flow: duplicate check (search customers by mobile/name, policy number + insurer match), confirm-or-create customer, refuses save without insurer and policy number.
- **Varni terminology (embedded in Blitz AI prompt):** Renewal Due Date is distinct from Expiry/Start dates (Excel RENEWAL DATE → Renewal Due Date, stored on `expiry_date`); PAYOUT = commission; TP = Third Party; CODE DETAILS = responsible agent; HASTAK blank = Our Office, filled = referred policy.
- Blitz AI `gatherCrmContext` pulls real policy rows (renewal-due windows with days remaining/overdue) + commission totals; all queries agent-scoped (RLS-respecting); every answer audit-logged.
- Inspection-only sessions: no changes/disconnections/migrations unless explicitly asked.
- Bulk management (done): soft delete with Trash; hard delete blocked for customers with linked policies. Commission filters sourced from real records; vehicle-type filter via vehicle records.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, Agent, creation date; Customers by name, city, creation date. Rich filter set (renewal month/year, status, category, insurer, agent, HASTAK, Fresh/Port/Renew, ranges).
- Migration engine/export fixed; test dates use days 13–24 (day-first); 54/54 engine tests pass; typecheck + production build succeed.

## Open questions & assumptions

- Exact Supabase project name/reference unknown in-session; stored in `VITE_SUPABASE_URL`.
- Live Gemini end-to-end verification pending user testing (sandbox can't reach AI service or expose keys/URLs) — includes scanner extraction, duplicate detection, and Blitz renewal Q&A against real records.
- Agent assignment dropdown shows only the signed-in agent until more agent accounts exist.
- Minor hardening: `claims`, `import_jobs`, `import_mapping_templates` retain anonymous-role grants; RLS prevents exposure.
- Whether other SECURITY DEFINER functions should follow the edge-function gatekeeper pattern is unconfirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color/typography direction beyond inferred teal accent and `.bolt/prompt` defaults.
- Whether archived records need separate views/permissions beyond archive flag is undecided.