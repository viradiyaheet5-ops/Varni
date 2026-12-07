# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents (brand: Varni / Varni Insurance).
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import/migration, audit trail, AI features.
- React + TypeScript + Supabase (vite-react template). Supabase client in `src/lib/supabase.ts` via `VITE_SUPABASE_URL` / anon key. Live project: 28 tables, real FKs, live data.
- Intelligent Customer & Policy Scanner (done): extracts customer name, mobile, policy number, insurer, category, premium, sum insured, vehicle number, Renewal Due Date, agent; handles PDFs (base64 inline Gemini upload), photos, text.
- Blitz AI answers from actual row-level policy data (due this month, next 7 days, overdue) with real commission totals.
- Smart Vehicle Recognition (done): OCR/manual Indian registration recognition + normalisation ("mh 1 ab 1234" → MH 01 AB 1234, pads RTO office numbers), structural validation, duplicate-vehicle check, Two-Wheeler/Four-Wheeler/Other Motor classification, customer-linking confirm dialog, motor policy field extraction.
- **PWA (done):** installable app — full icon set generated from Varni logo (home-screen, maskable, favicon, Apple touch), manifest, service worker, standalone display mode, themed status bar, notch-safe content, in-app install suggestion card.

## Brand personality & voice

- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first, production-grade UI; Tailwind CSS, lucide-react icons, React hooks, `@/` path alias. Teal/green Varni accent.
- Sidebar navigation with route sections including a "Business" section; mobile uses hamburger drawer plus bottom nav (Home, Customers, AI Advisor, Renewals AI, Biz AI) with clear active states; nav must not cover content.
- Recurring pattern: list/detail pages with date grouping and expandable detail panels (Audit Trail has module-type filter).
- Varni logo asset on loading states (centered logo + teal spinner ring + "Varni Insurance" label), splash screen, auth header, and PWA icons.
- Mobile card layouts replace cramped desktop tables; desktop experience preserved; large touch targets (min 44px), full-width forms/buttons, press-compression feedback on cards for touch devices.
- `SecurityAdvisor` in-app panel surfaces Supabase security findings.
- AI errors shown as plain-language, actionable messages — not raw dumps.
- Scanner verification UX: editable field grid with confidence badges (green/amber/red), warning banners, corrections shown as original → suggested, persisted to `document_scans.extracted`. Duplicate/matching confirm step before save.
- Vehicle-match dialog: recognised number with inline correction, plain-language invalid-structure warning, confirmable vehicle class, customer selection; existing registration shows linked owner and asks confirmation — never silently creates duplicates.
- Bulk-management UX pattern (Customers & Policies): checkbox multi-select, selection-count action bar, typed confirmation ("DELETE ALL") for destructive actions, Trash tab with Restore / Delete forever.
- Delete All: clearly visible red link, Primary-Manager-only (hidden otherwise), dialog shows exact record count, requires typing "DELETE ALL"; never a single-click action.
- Lists: instant client-side search + filter, saved-filter chips, reset-all button, pagination (25/page) with record count; "select all matching filters" spans all pages.
- Offline UX: small "You're offline — data will refresh when you reconnect" pill on network loss; explicitly no fake offline data display.

## Decisions, constraints & rationale

- All forms write directly to the connected database — no mock/local business data. Only browser storage: splash-sound mute preference, saved filters.
- Data model: `customers`, `policies` (with `details` JSON), `vehicles`, `claims` + `claim_events`, `documents`, `document_scans` (raw extraction in `extracted`), family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`.
- Documents upload to Supabase Storage bucket `customer-documents`; 1-hour signed URLs.
- Auth: Supabase email/password, session persistence; sign-in required. RLS on all tables, owner-scoped via `agent_id`; child records verify parent ownership. `profiles.role` exists (`manager` = Primary Manager).
- **Gemini integration:** AI Advisor, Blitz AI, Document Scanner share one centralized model config defaulting to `gemini-3.5-flash-lite`, overridable via `GEMINI_MODEL`. `GEMINI_API_KEY` only in Edge Function secrets — never frontend.
- Scanner extraction contract: per-field `{value, confidence, original_text}` + `corrections`; null when absent — never invent data. Never silently change customer/financial info.
- Scanner save flow: duplicate check, confirm-or-create customer, refuses save without insurer and policy number.
- **No authorised RTO vehicle-data API connected** — classification uses document make/model via AI extraction plus user confirmation (explicit user requirement).
- **Varni terminology (embedded in Blitz AI prompt):** Renewal Due Date distinct from Expiry/Start dates; PAYOUT = commission; TP = Third Party; CODE DETAILS = responsible agent; HASTAK blank = Our Office, filled = referred policy.
- Blitz AI `gatherCrmContext` pulls real policy rows + commission totals; all queries agent-scoped; every answer audit-logged.
- **Delete system:** single deletes are ID-based soft-deletes to Trash (recoverable), audit-logged, list refreshes immediately. Bulk "delete forever" uses server-side functions, atomic, caller-scoped, respect RLS, report true counts. Customer deletion handles linked policies/documents safely.
- **Delete All DB functions fixed (verified):** root cause of "DELETE requires a WHERE clause" was unfiltered `DELETE FROM customers/policies` inside the functions. All deletes now carry an explicit `WHERE agent_id = auth.uid()` clause scoped to the signed-in manager; manager guard runs first and re-verified rejecting non-managers. No fake WHERE conditions; no safety protections disabled.
- **Delete-all-filtered:** when filters are active, the frontend deletes the filtered record IDs in batches of 500 via explicit ID filters (`.in('id', ids)`), with a report on partial failure; with no filters it uses the manager-gated all-records function. Confirmation dialog unchanged.
- **Delete All:** separate functions for customers (removes linked data) vs policies (policies only, retains customers); re-runs on removed rows are harmless.
- **Primary Manager role assigned:** `viradiyaheet@gmail.com` promoted to Primary Manager in DB (Dec 2025); role enforced server-side. Live data volume: ~321 customers, ~400 policies.
- Inspection-only sessions: no changes/disconnections/migrations unless explicitly asked.
- **PWA/service-worker rules:** SW caches app shell only (icons, code bundles); all Supabase/API traffic is always fetched live and never cached — private documents and signed URLs must not be cached. No offline database claimed or implemented.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, Agent, creation date; Customers by name, city, creation date. Rich filter set.
- Migration engine/export fixed; test dates use days 13–24 (day-first); tests 77/77; typecheck + production build pass (PWA files verified in output). Explicit vehicle-class hint takes priority over make/model keywords.

## Open questions & assumptions

- Live Gemini end-to-end verification pending user testing (sandbox can't reach AI service or expose keys/URLs).
- Whether an authorised RTO vehicle-data provider will be connected later is open.
- User has not yet confirmed Delete All works end-to-end in the browser after the WHERE-clause fix (DB-level and tests verified).
- On-device visual QA at exact widths (320/360/375/390/430/768/1024/1440px) still…