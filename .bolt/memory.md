# Project memory

## Product intent & audience

- Mobile-first CRM for Indian insurance agents.
- Core domains: customer management, policy tracking, renewals, claims, financial accounts.
- Built on React + TypeScript + Supabase, using the vite-react template.

## Brand personality & voice

- Brand name: **Varni** / **Varni Insurance**.
- Clean, professional, trustworthy financial-tool tone.

## Visual design & UX direction

- Mobile-first layout; production-grade UI expected by default (per `.bolt/prompt`).
- Stack uses Tailwind CSS, lucide-react icons, React hooks, and the `@/` path alias for imports.
- Sidebar navigation groups routes into sections, including a "Business" section.
- List/detail pages use date grouping with expandable detail panels as a recurring pattern.
- A `SecurityAdvisor` UI panel exists in-app for surfacing Supabase security findings.
- Varni logo image exists in project assets and is used across loading and auth surfaces.
- Loading states use the Varni logo centered with a teal spinner ring rotating around it, plus a "Varni Insurance" label below — not plain spinners.
- Startup splash screen already uses the logo.
- Auth/login page displays the logo prominently in its header.

## Decisions, constraints & rationale

- Supabase Postgres function `public.security_audit()` had `EXECUTE` revoked from the `authenticated` role; it is no longer callable via `/rest/v1/rpc/security_audit` by signed-in users.
- A server-side edge function (`security-audit`) gates access: it verifies the caller, checks `profiles.role = 'manager'`, and only then invokes the audit function with the service role key.
- Pattern established: sensitive SECURITY DEFINER database functions are wrapped by edge functions that perform role checks, rather than being exposed to `authenticated`.
- `profiles` table has a `role` column with at least a `manager` value.
- Supabase Security Advisor currently reports zero findings.
- `audit_logs` table records entries across domains: bulk Excel imports (with module counts and error details), security operations, AI advisor actions, and WhatsApp sends.
- An "Audit Trail" page was added under the Business section; it shows all `audit_logs` entries grouped by date with expandable detail panels and a module-type filter.
- Export-to-Excel on the Audit Trail page is restricted to managers; agents can view but not export.
- Logo should appear in all loading states (app auth-check loading, startup splash, auth page), per user request.

## Open questions & assumptions

- Whether other SECURITY DEFINER functions exist that should follow the same edge-function gatekeeper pattern is not yet confirmed.
- Full RBAC role set beyond `manager` not yet enumerated.
- No explicit color or typography direction beyond inferred teal accent for loading spinners and `.bolt/prompt` defaults.