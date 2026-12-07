# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents (brand: Varni / Varni Insurance).
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import/migration, audit trail, AI features.
- React + TypeScript + Supabase (vite-react template). Supabase client in `src/lib/supabase.ts` via `VITE_SUPABASE_URL` / anon key. Live project: 28 tables, real FKs, live data.
- Intelligent Customer & Policy Scanner (done): extracts customer name, mobile, policy number, insurer, category, premium, sum insured, vehicle number, Renewal Due Date, agent; handles PDFs (base64 inline Gemini upload), photos, text.
- Blitz AI answers from actual row-level policy data (due this month, next 7 days, overdue) with real commission totals.
- Smart Vehicle Recognition (done): OCR/manual Indian registration recognition + normalisation ("mh 1 ab 1234" → MH 01 AB 1234, pads RTO office numbers), structural validation (rejects RTO code "00" to catch OCR letter-in-digit errors), duplicate-vehicle check, Two-Wheeler/Four-Wheeler/Other Motor classification, customer-linking confirm dialog, motor policy field extraction (make/model, IDV, TP, premium, Renewal Due Date).

## Brand personality & voice

- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first, production-grade UI; Tailwind CSS, lucide-react icons, React hooks, `@/` path alias.
- Sidebar navigation with route sections including a "Business" section.
- Recurring pattern: list/detail pages with date grouping and expandable detail panels (Audit Trail also has a module-type filter).
- Varni logo asset on loading states (centered logo + teal spinner ring + "Varni Insurance" label), splash screen, and auth header.
- `SecurityAdvisor` in-app panel surfaces Supabase security findings.
- AI errors shown as plain-language, actionable messages (quota, invalid key, model unavailable, outages) — not raw dumps.
- Scanner verification UX: editable field grid with confidence badges (green/amber/red), warning banners for uncertain values, corrections shown as original → suggested, edits persisted back to `document_scans.extracted`. Duplicate/matching confirm step before save.
- Vehicle-match dialog: shows recognised number with inline correction + plain-language invalid-structure warning, confirmable vehicle class with editable make/model, customer selection; existing registration shows linked owner and asks confirmation (explicit warning on ownership change/shared vehicle) — never silently creates duplicates.
- Vehicle manual form: live validation + formatted-number preview as the user types.
- Bulk-management UX pattern (Customers & Policies): checkbox multi-select, selection-count action bar, confirmation before destructive actions, Trash tab with Restore / Delete forever.
- Lists: instant client-side search + filter, saved-filter chips, reset-all button, pagination (25/page) with record count.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage: splash-sound mute preference, saved filters.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles` (linked to customers and policies; multiple vehicles per customer, multiple policies per vehicle), `claims` + `claim_events`, `documents`, `document_scans` (raw extraction in `extracted`), family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket `customer-documents`; 1-hour signed URLs; claims attachments use same bucket.
- Auth: Supabase email/password, session persistence; sign-in required. RLS on all tables, owner-scoped via `agent_id`; child records verify parent ownership. `profiles.role` exists (at least `manager`).
- Sensitive SECURITY DEFINER functions gated by edge functions (e.g., `security-audit` for `role = 'manager'`).
- **Gemini integration:** AI Advisor, Blitz AI, Document Scanner share one centralized model config defaulting to `gemini-3.5-flash-lite`, overridable via `GEMINI_MODEL`. `GEMINI_API_KEY` only in Edge Function secrets — never frontend. Scanner edge function redeployed with vehicle fields.
- Scanner extraction contract: per-field `{value, confidence, original_text}` + `corrections` list; null when absent — never invent data. Never silently change customer/financial info.
- Scanner save flow: duplicate check (customer by mobile/name, policy number + insurer match), confirm-or-create customer, refuses save without insurer and policy number.
- **No authorised RTO vehicle-data API is connected** — classification uses document make/model via AI extraction plus user confirmation; no live RTO details fetched or invented (explicit user requirement).
- **Varni terminology (embedded in Blitz AI prompt):** Renewal Due Date is distinct from Expiry/Start dates (Excel RENEWAL DATE → Renewal Due Date, stored on `expiry_date`); PAYOUT = commission; TP = Third Party; CODE DETAILS = responsible agent; HASTAK blank = Our Office, filled = referred policy.
- Blitz AI `gatherCrmContext` pulls real policy rows + commission totals; all queries agent-scoped (RLS-respecting); every answer audit-logged.
- Inspection-only sessions: no changes/disconnections/migrations unless explicitly asked.
- Bulk management (done): soft delete with Trash; hard delete blocked for customers with linked policies. Commission filters sourced from real records; vehicle-type filter via vehicle records.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, Agent, creation date; Customers by name, city, creation date. Rich filter set (renewal month/year, status, category, insurer, agent, HASTAK, Fresh/Port/Renew, ranges).
- Migration engine/export fixed; test dates use days 13–24 (day-first); tests now 77/77 (23 new for registration formats GJ/MH/DL/UP, dashes, spacing, legacy plates, OCR mistakes, invalid structures, classification, customer linking); typecheck + production build succeed. Explicit vehicle-class hint takes priority over make/model keywords.

## Open questions & assumptions

- Exact Supabase project name/reference unknown in-session; stored in `VITE_SUPABASE_URL`.
- Live Gemini end-to-end verification pending user testing (sandbox can't reach AI service or expose keys/URLs) — includes scanner extraction, duplicate detection, vehicle recognition, and Blitz renewal Q&A against real records.
- Whether an authorised RTO vehicle-data provider will be connected later is open; current classification is AI/OCR + confirmation only.
- Agent assignment dropdown shows only the signed-in agent until more agent accounts exist.
- Minor hardening: `claims`, `import_jobs`, `import_mapping_templates` retain anonymous-role grants; RLS prevents exposure.
- Whether other SECURITY DEFINER functions should follow the edge-function gatekeeper pattern is unconfirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color/typography direction beyond inferred teal accent and `.bolt/prompt` defaults.
- Whether archived records need separate views/permissions beyond archive flag is undecided.