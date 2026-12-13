BEGIN;

ALTER TABLE public.direct_messages
  ALTER COLUMN content DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT CHECK (media_type IN ('image'));

ALTER TABLE public.direct_messages DROP CONSTRAINT IF EXISTS direct_messages_content_check;
ALTER TABLE public.direct_messages DROP CONSTRAINT IF EXISTS direct_messages_content_or_media_check;
ALTER TABLE public.direct_messages
  ADD CONSTRAINT direct_messages_content_or_media_check
  CHECK (
    (content IS NOT NULL AND char_length(btrim(content)) BETWEEN 1 AND 4000)
    OR (media_url IS NOT NULL AND media_type = 'image')
  );

CREATE TABLE IF NOT EXISTS public.direct_conversation_preferences (
  conversation_id UUID NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme_mode TEXT NOT NULL DEFAULT 'default' CHECK (theme_mode IN ('default', 'dynamic', 'wallpaper')),
  accent_color TEXT NOT NULL DEFAULT '#B3241F' CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  wallpaper_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

ALTER TABLE public.direct_conversation_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS direct_preferences_owner_read ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_read ON public.direct_conversation_preferences
  FOR SELECT TO authenticated USING (
    user_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    )
  );
DROP POLICY IF EXISTS direct_preferences_owner_insert ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_insert ON public.direct_conversation_preferences
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() AND EXISTS (
      SELECT 1 FROM public.direct_conversations conversation
      WHERE conversation.id = conversation_id
        AND auth.uid() IN (conversation.user_one, conversation.user_two)
    )
  );
DROP POLICY IF EXISTS direct_preferences_owner_update ON public.direct_conversation_preferences;
CREATE POLICY direct_preferences_owner_update ON public.direct_conversation_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

COMMIT;
