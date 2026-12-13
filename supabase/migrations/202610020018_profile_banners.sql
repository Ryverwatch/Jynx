-- Add custom image banners to user profiles.
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS banner_url text;

COMMIT;
