# Add “Log in with SKOOLchat” to another Make website

This flow uses OAuth-style authorization codes with PKCE. The other website must use the **same Supabase project** as SKOOLchat. It receives its own normal Supabase session; no SKOOLchat access token, refresh token, password, or messages are placed in a URL.

## 1. Enable the provider

1. Run the complete `supabase/full_setup.sql` in the Supabase SQL Editor.
2. Deploy the updated `supabase/functions/server/index.tsx` Edge Function.
3. Register the other website with its exact callback URL:

```sql
INSERT INTO public.skool_oauth_clients (client_id, name, redirect_uris)
VALUES (
  'my-other-site',
  'My Other Site',
  ARRAY['https://YOUR-OTHER-SITE.example/auth/skoolchat']
)
ON CONFLICT (client_id) DO UPDATE
SET name = EXCLUDED.name,
    redirect_uris = EXCLUDED.redirect_uris,
    enabled = TRUE;
```

Never register a wildcard callback URL.

## 2. Add the button to the other website

Use the deployed SKOOLchat URL, the registered client ID, and the exact callback URL:

```ts
const SKOOLCHAT_URL = 'https://YOUR-SKOOLCHAT-SITE.example'
const CLIENT_ID = 'my-other-site'
const REDIRECT_URI = `${window.location.origin}/auth/skoolchat`

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export async function loginWithSkoolchat() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const state = base64url(crypto.getRandomValues(new Uint8Array(24)))

  sessionStorage.setItem('skool_oauth_verifier', verifier)
  sessionStorage.setItem('skool_oauth_state', state)

  const authorize = new URL(SKOOLCHAT_URL)
  authorize.searchParams.set('skool_oauth', 'authorize')
  authorize.searchParams.set('response_type', 'code')
  authorize.searchParams.set('client_id', CLIENT_ID)
  authorize.searchParams.set('redirect_uri', REDIRECT_URI)
  authorize.searchParams.set('state', state)
  authorize.searchParams.set('code_challenge', base64url(new Uint8Array(digest)))
  authorize.searchParams.set('code_challenge_method', 'S256')
  window.location.assign(authorize)
}
```

Connect `loginWithSkoolchat` to the separate website’s **Log in with SKOOLchat** button.

## 3. Handle the callback

The separate website’s Supabase client must point to the same project as SKOOLchat.

```ts
import { supabase } from './supabase'

const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co'
const OAUTH_SERVER =
  `${SUPABASE_URL}/functions/v1/server/make-server-b603fe12/oauth`
const CLIENT_ID = 'my-other-site'
const REDIRECT_URI = `${window.location.origin}/auth/skoolchat`

export async function finishSkoolchatLogin() {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  const returnedState = params.get('state')
  const expectedState = sessionStorage.getItem('skool_oauth_state')
  const verifier = sessionStorage.getItem('skool_oauth_verifier')

  if (!code || !verifier || !expectedState || returnedState !== expectedState) {
    throw new Error('Invalid SKOOLchat login response.')
  }

  sessionStorage.removeItem('skool_oauth_state')
  sessionStorage.removeItem('skool_oauth_verifier')

  const response = await fetch(`${OAUTH_SERVER}/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'SKOOLchat login failed.')

  const { error } = await supabase.auth.verifyOtp({
    token_hash: result.token_hash,
    type: 'magiclink',
  })
  if (error) throw error

  window.history.replaceState({}, '', '/')
}
```

After `verifyOtp`, the user is logged into the other website through a normal Supabase session. Its app can read the matching row in `profiles` to show the same SKOOLchat display name, username, and avatar.
