-- Add Discord-style profile details without decorative/Nitro fields.
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS banner_color text DEFAULT '#B3241F';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_bio_length;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_bio_length
  CHECK (bio IS NULL OR char_length(bio) <= 190);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_banner_color_format;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_banner_color_format
  CHECK (banner_color IS NULL OR banner_color ~ '^#[0-9A-Fa-f]{6}$');

COMMIT;
