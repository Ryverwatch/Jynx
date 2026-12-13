-- Track when a chat message was edited.
BEGIN;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

COMMIT;
