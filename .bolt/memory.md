# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents (brand: Varni / Varni Insurance).
- Core domains: customer management, policy tracking, renewals, claims, financial accounts, documents, Excel import/migration, audit trail, AI features.
- React + TypeScript + Supabase (vite-react template). Supabase client in `src/lib/supabase.ts` via `VITE_SUPABASE_URL` / anon key. Live project: 28 tables, real FKs, live data (~321 customers, ~400 policies).
- Intelligent Customer & Policy Scanner (done): extracts customer name, mobile, policy number, insurer, category, premium, sum insured, vehicle number, Renewal Due Date, agent; handles PDFs, photos, text.
- Blitz AI answers from actual row-level policy data with real commission totals.
- Smart Vehicle Recognition (done): OCR + Indian registration normalisation, structural validation, duplicate check, motor classification, customer-linking confirm dialog.
- PWA (done): installable, full icon set from Varni logo, service worker, standalone mode, notch-safe.
- Insurance Intelligence Agent upgrade (done): all AI agents (AI Advisor, Blitz AI, Biz AI, Renewals AI) retrained as expert Indian-insurance agents across 8 domains; shared knowledge base; agents cite "Sources: ..." under replies.
- Knowledge Base screen (done): Articles, Feedback, Test questions, History tabs; summary cards; 12 starter articles seeded live.
- Knowledge Ingestion (done): upload → chunking → embedding/indexing → approval gate → Published/Indexed; per-document processing log; documents must have indexed chunks before Approve & Publish succeeds.
- Feedback loop: Helpful / Not helpful buttons on every AI reply in AI Advisor and Biz AI.

## Brand personality & voice

- Clean, professional, trustworthy financial-tool tone.
- AI explains complex insurance terms simply; plain-language, actionable error messages.

## Visual design & UX direction

- Mobile-first, production-grade UI; Tailwind CSS, lucide-react icons, `@/` alias. Teal/green Varni accent.
- Sidebar navigation with "Business" section; mobile hamburger drawer + bottom nav (Home, Customers, AI Advisor, Renewals AI, Biz AI); nav must not cover content.
- Recurring pattern: list/detail pages with date grouping, expandable panels, module-type filters (Audit Trail).
- Varni logo on loading states, splash, auth header, PWA icons.
- Mobile card layouts replace tables; ≥44px touch targets, full-width forms, press-compression feedback; desktop preserved.
- **Responsive grid rule:** fixed multi-column rows (stat cards, form inputs like Make/Model/Variant, claim-ratio rows) stack on phones and only go 3-across on larger screens.
- **Action-visibility rule:** edit/delete buttons always visible on phones/tablets; hover-reveal is desktop-only. Fixed across customer details, accounts, commissions.
- Scanner verification UX: editable field grid with confidence badges (green/amber/red), warning banners, original → suggested corrections. Vehicle-match dialog with inline correction and confirm steps — never silently duplicates.
- Bulk-management pattern: checkbox multi-select, selection-count action bar, typed confirmation ("DELETE ALL") for destructive actions, Trash tab with Restore / Delete forever.
- Lists: instant client-side search, saved-filter chips, reset-all, pagination (25/page) with record count; "select all matching filters" spans all pages.
- Offline: "You're offline — data will refresh when you reconnect" pill; no fake offline data.
- Message bubbles: copy action, citation ("Sources: ...") display, Helpful/Not-helpful feedback buttons.
- Knowledge Ingestion: status-driven document cards; recovery actions (Re-index) surfaced on documents stuck in states like "awaiting approval with zero indexed chunks"; real reason for failures shown, not just generic errors.

## Decisions, constraints & rationale

- All forms write directly to the DB — no mock data. Browser storage only for splash-sound mute and saved filters.
- Data model: `customers`, `policies` (`details` JSON), `vehicles`, `claims`/`claim_events`, `documents`, `document_scans`, family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`, plus knowledge-base/feedback/test/correction tables (live, confirmed).
- Documents → Storage bucket `customer-documents`; 1-hour signed URLs.
- Auth: Supabase email/password; RLS on all tables, owner-scoped via `agent_id`; `profiles.role` (`manager` = Primary Manager; `viradiyaheet@gmail.com` promoted Dec 2025).
- Gemini integration: centralized model config; **embedding model = `gemini-embedding-001` at 768 dimensions** (fits existing vector column). Legacy `text-embedding-004` was shut down by Google (Jan 14, 2026) — root cause of Knowledge Ingestion publish failures. `GEMINI_API_KEY` only in Edge Function secrets.
- Approval gate by design: documents with zero indexed chunks cannot be published; publish errors show real cause in processing log. Reprocess path now accepts "awaiting approval + no index" state; Re-index button added.
- Biz AI (ai-business-assistant) previously called a missing semantic-search helper — restored in-file; it would have crashed on every question.
- Scanner contract: per-field `{value, confidence, original_text}` + `corrections`; null when absent — never invent data. Save flow: duplicate check, confirm-or-create customer, refuses save without insurer + policy number.
- No authorised RTO vehicle-data API connected — classification via AI extraction + user confirmation (explicit requirement).
- Varni terminology (embedded in all agent prompts): Renewal Due Date ≠ Expiry/Start dates; PAYOUT = commission; TP = Third Party; CODE DETAILS = responsible agent; HASTAK = referring agent (blank = Our Office); one customer → multiple policies.
- AI agent rules: retrieve verified knowledge before answering; cite sources; never invent benefits/premiums/coverage; surface exclusions/limitations; ask when info missing; never guarantee claim approval; recommend objectively, never by commission; respect CRM permissions; require approval before consequential actions.
- Blitz AI `gatherCrmContext` pulls real policy rows + commission totals; agent-scoped; audit-logged.
- Delete system: single deletes = ID-based soft-deletes to Trash, audit-logged. Bulk delete-forever uses server-side functions, atomic, RLS-respecting, true counts, explicit `WHERE agent_id = auth.uid()`; separate customer vs policy functions; filtered deletion batches IDs of 500 via `.in('id', ids)`; Primary-Manager-only, typed "DELETE ALL" confirmation.
- PWA/service-worker: caches app shell only; Supabase/API traffic always live, never cached; no offline DB.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, agent, created; Customers by name, city, created. Rich filters.
- Migration engine/export fixed; day-first dates (test days 13–24); tests 77/77; typecheck + production build pass.

## Open questions & assumptions

- **Pending user action:** user must click Re-index on "Insurance Policy Document" (now works with `gemini-embedding-001`), then Approve & Publish — sandbox can't reach Gemini. End-to-end publish/index/searchability not yet confirmed.
- Live Gemini end-to-end verification pending user testing (sandbox can't reach AI service or expose keys/URLs).
- Authorised RTO vehicle-data provider connection still open.
- User has not confirmed Delete All works end-to-end in browser after the WHERE-clause fix.
- On-device visual QA pending: stacked layouts and always-visible edit/delete buttons on real phone (320–1440px widths).
- Knowledge-base accuracy depends on user maintaining/correcting articles; test pass-rate baseline not yet established.