/*
# Add type-specific details and vehicle link to policies

## Purpose
The Add Policy form is becoming dynamic — different fields appear based on policy type
(life, health, motor, general). We need a place to store those type-specific fields
without creating dozens of nullable columns, and we need to optionally link motor
policies to existing vehicle records.

## Changes to existing `policies` table (non-destructive — ADD COLUMN only)

1. `details` (jsonb, nullable, default '{}')
   - Stores type-specific policy attributes as a JSON object.
   - LIFE:     { death_benefit, policy_term, premium_payment_term }
   - HEALTH:   { coverage_type, members_covered, room_rent_limit, waiting_period }
   - MOTOR:    { idv, motor_policy_type, ncb, vehicle_make_model, vehicle_registration }
   - GENERAL:  { risk_details, policy_specific_info }
   - Existing policies get '{}' as default — no data loss, no breakage.

2. `vehicle_id` (uuid, nullable)
   - Optional foreign key to `vehicles(id)` for motor policies.
   - ON DELETE SET NULL — deleting a vehicle unlinks the policy but does NOT delete the policy.
   - Indexed for efficient lookup.

## Security
- No changes to existing RLS policies. The policies table already has owner-scoped
  CRUD policies (`auth.uid() = agent_id`). The new columns inherit those policies
  automatically — no new policy statements needed.
- No changes to grants — `authenticated` already has SELECT/INSERT/UPDATE/DELETE.
- The `vehicle_id` FK references `vehicles(id)` which has the same agent-scoped RLS,
  so an agent can only link to vehicles they own (enforced by the existing INSERT/UPDATE
  policies on `vehicles` and the SELECT policy on `policies`).

## Important Notes
- This migration does NOT delete, rename, or change the type of any existing column.
- Existing policies continue to work unchanged — `details` defaults to '{}' and
  `vehicle_id` defaults to NULL.
- The `ON DELETE SET NULL` on `vehicle_id` ensures deleting a vehicle never cascades
  to delete the linked policy (unlike `ON DELETE CASCADE` which would).
*/

-- Add details JSONB column for type-specific policy attributes
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'policies' AND column_name = 'details'
  ) THEN
    ALTER TABLE policies ADD COLUMN details jsonb DEFAULT '{}';
  END IF;
END $$;

-- Add optional vehicle_id FK for motor policies
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'policies' AND column_name = 'vehicle_id'
  ) THEN
    ALTER TABLE policies ADD COLUMN vehicle_id uuid;
    ALTER TABLE policies ADD CONSTRAINT policies_vehicle_id_fkey
      FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Index for vehicle_id lookups
CREATE INDEX IF NOT EXISTS idx_policies_vehicle_id ON policies(vehicle_id);
