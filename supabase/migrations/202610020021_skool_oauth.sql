-- Registered apps and one-time PKCE authorization codes for "Log in with SKOOLchat".
CREATE TABLE IF NOT EXISTS public.skool_oauth_clients (
  client_id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  redirect_uris TEXT[] NOT NULL CHECK (cardinality(redirect_uris) > 0),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.skool_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES public.skool_oauth_clients(client_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '5 minutes',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS skool_oauth_codes_expiry_idx
  ON public.skool_oauth_codes(expires_at);

ALTER TABLE public.skool_oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skool_oauth_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.skool_oauth_clients FROM anon, authenticated;
REVOKE ALL ON public.skool_oauth_codes FROM anon, authenticated;

-- Register each separate website with an exact callback URL. Replace these values:
-- INSERT INTO public.skool_oauth_clients (client_id, name, redirect_uris)
-- VALUES ('my-other-site', 'My Other Site', ARRAY['https://example.com/auth/skoolchat']);
