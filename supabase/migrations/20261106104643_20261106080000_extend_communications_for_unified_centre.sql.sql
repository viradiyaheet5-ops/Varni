/*
# Extend communications table for the Unified Communication Centre

## Purpose
The existing `communications` table only supported WhatsApp renewal reminders with a
fixed workflow status. This migration extends it (non-destructively) so it can also
record general SMS messages, ad-hoc WhatsApp messages (not tied to a renewal template),
free-form communication notes, delivery status reported by the provider, and the agent
who initiated each message. No existing rows, columns, or data are removed or changed
in type; all additions are nullable or have safe defaults so the table stays
backwards-compatible with the existing Renewal Message Composer and Communication History.

## Changes to `communications`
1. `channel` — the CHECK constraint is widened from `('whatsapp')` to `('whatsapp','sms')`.
   The column default stays 'whatsapp', so existing inserts that omit channel keep working.
2. `delivery_status` (new, nullable text) — one of 'pending', 'sent', 'delivered', 'failed'.
   NULL means "not tracked" (the app never claims delivery without provider confirmation).
   Default is NULL on purpose so existing rows are not falsely marked as delivered.
3. `delivery_note` (new, nullable text) — free text describing provider feedback, e.g. an
   error reason or a delivery timestamp acknowledgement.
4. `agent_name` (new, nullable text) — the display name of the agent who initiated the
   message, captured at send time for the timeline even if the agent later changes their
   profile name. Existing rows are NULL (shown as "Agent" in the UI).
5. `note` (new, nullable text) — a free-form communication note added by the agent, used
   by the "Add communication note" quick action and visible in the timeline.
6. `category` (new, nullable text) — the insurance category this message relates to
   ('life','health','motor','general') or NULL for non-policy messages. Lets the
   Communication Centre filter by insurance category. It is derived from the linked
   policy when present, but stored explicitly so SMS/notes without a policy link can
   still be categorized.

## Indexes
- `idx_communications_channel` on `channel` for channel filtering.
- `idx_communications_delivery_status` on `delivery_status` for status filtering.
- `idx_communications_category` on `category` for category filtering.
- `idx_communications_created_at` on `created_at` (descending via the query order) for
  the chronological timeline.

## Security
- RLS was already enabled and owner-scoped; no policy logic changes are needed because
  the new columns are written by the same authenticated agent who owns the row.
- Existing `GRANT SELECT, INSERT, UPDATE, DELETE ON communications TO authenticated`
  already covers the new columns (table-level grant covers all columns). No new grant
  is required.

## Important notes
1. No existing table, column, or row is removed or changed in type. The CHECK
   constraint on `channel` is replaced (DROP + ADD) to widen it; existing 'whatsapp'
   rows still satisfy the new constraint.
2. The migration is safe to re-run: every statement is idempotent (IF NOT EXISTS for
   columns, DROP IF EXISTS for constraints and indexes before re-creating).
3. `delivery_status` is intentionally nullable. The app must never set it to
   'delivered' without provider confirmation; the UI treats NULL as "Not confirmed".
*/

-- 1. Widen the channel CHECK constraint to allow 'sms'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'communications'
      AND constraint_name = 'communications_channel_check'
      AND table_schema = 'public'
  ) THEN
    ALTER TABLE communications DROP CONSTRAINT communications_channel_check;
  END IF;
END$$;
ALTER TABLE communications
  ADD CONSTRAINT communications_channel_check CHECK (channel IN ('whatsapp', 'sms'));

-- 2. Add new columns idempotently
ALTER TABLE communications ADD COLUMN IF NOT EXISTS delivery_status text
  CHECK (delivery_status IN ('pending', 'sent', 'delivered', 'failed'));
ALTER TABLE communications ADD COLUMN IF NOT EXISTS delivery_note text;
ALTER TABLE communications ADD COLUMN IF NOT EXISTS agent_name text;
ALTER TABLE communications ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE communications ADD COLUMN IF NOT EXISTS category text
  CHECK (category IS NULL OR category IN ('life', 'health', 'motor', 'general'));

-- 3. Indexes for Communication Centre filtering and timeline ordering
CREATE INDEX IF NOT EXISTS idx_communications_channel ON communications(channel);
CREATE INDEX IF NOT EXISTS idx_communications_delivery_status ON communications(delivery_status);
CREATE INDEX IF NOT EXISTS idx_communications_category ON communications(category);
CREATE INDEX IF NOT EXISTS idx_communications_created_at ON communications(created_at DESC);
