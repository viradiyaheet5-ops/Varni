/*
# Vehicle management + claim tracking upgrades

1. Modified Tables
- `vehicles`:
  - `vehicle_type` (text, nullable) — body style such as car, bike, commercial.
    CHECK constrained to: car / bike / scooter / commercial / other.
  - `archived` (boolean, NOT NULL, default false) — soft archive flag so
    vehicle history is never lost by deletion.
- `claims`:
  - `claim_type` (text, nullable) — e.g. accident / theft / third_party / fire /
    hospitalization / other.
  - `settlement_amount` (numeric(12,2), nullable) — final settled payout.
  - `settlement_date` (date, nullable) — when the claim was settled.
  - `status` CHECK widened to include 'initiated' (new claims start here).

2. New Tables
- `claim_events` — audit trail of claim status changes and notes.
  - `id` (uuid, primary key)
  - `claim_id` (uuid, NOT NULL, references claims ON DELETE CASCADE)
  - `agent_id` (uuid, NOT NULL, defaults to auth.uid())
  - `status` (text, NOT NULL) — the status recorded at this event
  - `note` (text, nullable)
  - `created_at` (timestamptz, default now())

3. Security changes
- RLS enabled on `claim_events`.
- Grants: `authenticated` gets full CRUD on `claim_events`; `anon` gets nothing
  (the app requires sign-in).
- Policies on `claim_events` are owner-scoped via the parent claim:
  each agent can only touch events of their own claims.
- Existing vehicles/claims RLS (agent-scoped) is unchanged and continues to
  protect the new columns.

4. Important notes
- No data is dropped or deleted; all new columns are nullable with safe
  defaults, so existing rows remain valid.
- The migration is idempotent: column additions are conditional, the CHECK
  constraints are dropped and re-added by name, and policies are dropped
  before creation.
*/

-- ===== vehicles: vehicle_type + archived =====
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vehicles' AND column_name='vehicle_type') THEN
    ALTER TABLE public.vehicles ADD COLUMN vehicle_type text CHECK (vehicle_type IN ('car','bike','scooter','commercial','other'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vehicles' AND column_name='archived') THEN
    ALTER TABLE public.vehicles ADD COLUMN archived boolean NOT NULL DEFAULT false;
  END IF;
END $$;

-- ===== claims: claim_type + settlement fields + wider status =====
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='claims' AND column_name='claim_type') THEN
    ALTER TABLE public.claims ADD COLUMN claim_type text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='claims' AND column_name='settlement_amount') THEN
    ALTER TABLE public.claims ADD COLUMN settlement_amount numeric(12,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='claims' AND column_name='settlement_date') THEN
    ALTER TABLE public.claims ADD COLUMN settlement_date date;
  END IF;
END $$;

ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS claims_status_check;
ALTER TABLE public.claims ADD CONSTRAINT claims_status_check
  CHECK (status IN ('initiated','submitted','under_review','additional_info_required','approved','rejected','settled'));

-- ===== claim_events table =====
CREATE TABLE IF NOT EXISTS public.claim_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_claim_events_claim_id ON public.claim_events(claim_id);

ALTER TABLE public.claim_events ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.claim_events TO authenticated;

DROP POLICY IF EXISTS "select_own_claim_events" ON public.claim_events;
CREATE POLICY "select_own_claim_events" ON public.claim_events
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.claims c WHERE c.id = claim_events.claim_id AND c.agent_id = auth.uid()));

DROP POLICY IF EXISTS "insert_own_claim_events" ON public.claim_events;
CREATE POLICY "insert_own_claim_events" ON public.claim_events
FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.claims c WHERE c.id = claim_events.claim_id AND c.agent_id = auth.uid()));

DROP POLICY IF EXISTS "update_own_claim_events" ON public.claim_events;
CREATE POLICY "update_own_claim_events" ON public.claim_events
FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.claims c WHERE c.id = claim_events.claim_id AND c.agent_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.claims c WHERE c.id = claim_events.claim_id AND c.agent_id = auth.uid()));

DROP POLICY IF EXISTS "delete_own_claim_events" ON public.claim_events;
CREATE POLICY "delete_own_claim_events" ON public.claim_events
FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.claims c WHERE c.id = claim_events.claim_id AND c.agent_id = auth.uid()));
