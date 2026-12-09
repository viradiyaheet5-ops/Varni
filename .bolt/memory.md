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
- Knowledge Base screen (done): Articles, Feedback, Test questions, History tabs; 12 starter articles seeded live.
- Knowledge Ingestion (done): upload → chunking → embedding/indexing → approval gate → Published/Indexed; per-document processing log.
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
- **Responsive grid rule:** fixed multi-column rows (stat cards, form inputs, claim-ratio rows) stack on phones and only go 3-across on larger screens.
- **Action-visibility rule:** edit/delete buttons always visible on phones/tablets; hover-reveal is desktop-only.
- Scanner verification UX: editable field grid with confidence badges (green/amber/red), warning banners, original → suggested corrections. Vehicle-match dialog with inline correction and confirm steps — never silently duplicates.
- Bulk-management pattern: checkbox multi-select, selection-count action bar, typed confirmation ("DELETE ALL") for destructive actions, Trash tab with Restore / Delete forever.
- Lists: instant client-side search, saved-filter chips, reset-all, pagination (25/page) with record count; "select all matching filters" spans all pages.
- Offline: "You're offline — data will refresh when you reconnect" pill; no fake offline data.
- Message bubbles: copy action, citation ("Sources: ...") display, Helpful/Not-helpful feedback buttons.
- Knowledge Ingestion: status-driven document cards; recovery actions (Re-index) surfaced on stuck documents; real failure reasons shown in processing log, not generic errors.

## Decisions, constraints & rationale

- All forms write directly to the DB — no mock data. Browser storage only for splash-sound mute and saved filters.
- Data model: `customers`, `policies` (`details` JSON), `vehicles`, `claims`/`claim_events`, `documents`, `document_scans`, family members, nominees, activities, renewals, commissions, transactions, communications, AI sessions, audit logs, profiles, `import_jobs`, `import_mapping_templates`, plus knowledge-base/feedback/test/correction tables (live, confirmed).
- Documents → Storage bucket `customer-documents`; 1-hour signed URLs.
- Auth: Supabase email/password; RLS on all tables, owner-scoped via `agent_id`; `profiles.role` (`manager` = Primary Manager; `viradiyaheet@gmail.com` promoted Dec 2025).
- **Gemini config:** embedding model = `gemini-embedding-001` at 768 dimensions (ingestion + retrieval). Generative model comes from a shared `GEMINI_MODEL` setting read by all four AI edge functions; default `gemini-3.5-flash-lite` (confirmed supported). API keys only in Edge Function secrets.
- **Fixed: "unsupported Unicode escape sequence" (Knowledge Ingestion).** Root cause: PDF text extractor let NUL/control bytes from compressed streams survive into chunk text; Postgres rejects `\u0000` in text/JSON. Fix: sanitize step strips control characters before classify/chunk/embed/write. Applied and edge functions redeployed.
- **Fixed: "unexpected model name format" (Document Scanner).** Root cause: malformed `GEMINI_MODEL` setting value (prefix/quotes/whitespace). Fix: normalizer in all four functions strips prefixes/quotes/whitespace and falls back to the supported default generative model; scanner never uses the embedding model.
- pgvector storage verified: real `vector` column with HNSW cosine index; retrieval helper exists. No indexing changes needed.
- Approval gate by design: zero-indexed-chunk documents cannot publish; publish errors show real cause in processing log.
- Biz AI (ai-business-assistant) semantic-search helper previously restored in-file after being missing.
- Scanner contract: per-field `{value, confidence, original_text}` + `corrections`; null when absent — never invent data. Save flow: duplicate check, confirm-or-create customer, refuses save without insurer + policy number.
- No authorised RTO vehicle-data API connected — classification via AI extraction + user confirmation (explicit requirement).
- Varni terminology (embedded in all agent prompts): Renewal Due Date ≠ Expiry/Start dates; PAYOUT = commission; TP = Third Party; CODE DETAILS = responsible agent; HASTAK = referring agent (blank = Our Office); one customer → multiple policies.
- AI agent rules: retrieve verified knowledge before answering; cite sources; never invent benefits/premiums/coverage; surface exclusions/limitations; ask when info missing; never guarantee claim approval; recommend objectively, never by commission; respect CRM permissions; require approval before consequential actions.
- Blitz AI `gatherCrmContext` pulls real policy rows + commission totals; agent-scoped; audit-logged.
- Delete system: single deletes = ID-based soft-deletes to Trash, audit-logged. Bulk delete-forever uses server-side functions, atomic, RLS-respecting, explicit `WHERE agent_id = auth.uid()`; separate customer vs policy functions; batches of 500 via `.in('id', ids)`; Primary-Manager-only, typed "DELETE ALL" confirmation.
- PWA/service-worker: caches app shell only; Supabase/API traffic always live, never cached; no offline DB.
- Sorting: Policies by customer name, Renewal Due Date, premium, commission, insurer, category, agent, created; Customers by name, city, created. Rich filters.
- Migration engine/export fixed; day-first dates (test days 13–24); tests 77/77; typecheck + production build pass.

## Open questions & assumptions

- **Pending user action:** re-index the failed document ("31-25-0559135-05…") in Knowledge Ingestion (code fix deployed; sandbox can't reach Gemini or call deployed functions). Then Approve & Publish and test retrieval via AI Advisor / Biz AI ("Sources" citation). End-to-end publish/index/search not yet confirmed.
- If re-index fails again, processing log should show exact cause — awaiting user report.
- Authorised RTO vehicle-data provider connection still open.
- User has not confirmed Delete All works end-to-end in browser after the WHERE-clause fix.
- On…