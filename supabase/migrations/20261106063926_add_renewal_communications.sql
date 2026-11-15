/*
# Add renewal communication history and WhatsApp opt-out

## Purpose
Lets agents send renewal and expiry reminders to customers through WhatsApp click-to-chat,
and keeps a record of every message prepared, opened, and its outcome. Nothing is sent
automatically: the agent always reviews the message and presses Send in WhatsApp.

## New table: `communications`
One row per renewal message the agent prepared or opened.
- `customer_id` (required) - the customer the message belongs to. Deleting a customer removes their history.
- `agent_id` (defaults to the signed-in user) - the agent who sent or prepared the message.
- `policy_id` (optional) - the policy the message is about. Set to NULL if the policy is deleted.
- `vehicle_id` (optional) - the vehicle the message is about. Set to NULL if the vehicle is deleted.
- `channel` - currently always 'whatsapp'.
- `template_key` - which message template was used (for example renewal_30, vehicle_puc).
- `language` - english, gujarati, or hinglish.
- `message_text` - the exact text of the message at the time it was prepared or opened.
- `recipient_phone` - the normalized WhatsApp number used.
- `status` - prepared, whatsapp_opened, contacted, interested, renewal_completed, or follow_up_required.
- `created_at` / `updated_at` - timestamps, kept current by the shared update trigger.

## Modified table: `customers`
- `whatsapp_opt_out` (boolean, default false). Existing customers are unchanged (false).
  When true, the app blocks renewal messages to that customer.

## Security
- Row level security enabled on `communications`.
- Access granted to `authenticated` only, with the verbs the app uses.
- Four owner-scoped policies: an agent can only read and change rows where agent_id = their own user id.
- Inserts also require that the customer belongs to the same agent, so an agent cannot attach
  messages to another agent's customer.

## Important Notes
1. No existing table, column, or row is removed or changed in type.
2. The migration is safe to re-run.
*/

ALTER TABLE customers ADD COLUMN IF NOT EXISTS whatsapp_opt_out boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  policy_id uuid REFERENCES policies(id) ON DELETE SET NULL,
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp')),
  template_key text NOT NULL,
  language text NOT NULL CHECK (language IN ('english', 'gujarati', 'hinglish')),
  message_text text NOT NULL,
  recipient_phone text,
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'whatsapp_opened', 'contacted', 'interested', 'renewal_completed', 'follow_up_required')),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE communications ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON communications TO authenticated;

CREATE INDEX IF NOT EXISTS idx_communications_customer_id ON communications(customer_id);
CREATE INDEX IF NOT EXISTS idx_communications_agent_id ON communications(agent_id);
CREATE INDEX IF NOT EXISTS idx_communications_policy_id ON communications(policy_id);
CREATE INDEX IF NOT EXISTS idx_communications_vehicle_id ON communications(vehicle_id);

DROP TRIGGER IF EXISTS update_communications_updated_at ON communications;
CREATE TRIGGER update_communications_updated_at BEFORE UPDATE ON communications
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_communications" ON communications;
CREATE POLICY "select_own_communications" ON communications FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "insert_own_communications" ON communications;
CREATE POLICY "insert_own_communications" ON communications FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (SELECT 1 FROM customers c WHERE c.id = customer_id AND c.agent_id = auth.uid())
  );

DROP POLICY IF EXISTS "update_own_communications" ON communications;
CREATE POLICY "update_own_communications" ON communications FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "delete_own_communications" ON communications;
CREATE POLICY "delete_own_communications" ON communications FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);
