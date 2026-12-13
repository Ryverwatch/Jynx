import { useEffect, useMemo, useState } from 'react'
import type { Profile } from '../App'
import { supabase, supabaseUrl } from '../lib/supabase'

const oauthServerUrl = `${supabaseUrl}/functions/v1/server/make-server-b603fe12/oauth`

interface Props {
  profile: Profile
}

interface OAuthRequest {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
}

function readRequest(): OAuthRequest | null {
  const params = new URLSearchParams(window.location.search)
  if (params.get('skool_oauth') !== 'authorize') return null
  if (params.get('response_type') !== 'code' || params.get('code_challenge_method') !== 'S256') return null

  const request = {
    clientId: params.get('client_id') ?? '',
    redirectUri: params.get('redirect_uri') ?? '',
    state: params.get('state') ?? '',
    codeChallenge: params.get('code_challenge') ?? '',
  }

  return Object.values(request).every(Boolean) ? request : null
}

export function hasSkoolOAuthRequest() {
  return new URLSearchParams(window.location.search).get('skool_oauth') === 'authorize'
}

export default function SkoolOAuthConsent({ profile }: Props) {
  const request = useMemo(readRequest, [])
  const [clientName, setClientName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(request ? '' : 'This sign-in request is incomplete or invalid.')

  useEffect(() => {
    if (!request) return
    const params = new URLSearchParams({
      client_id: request.clientId,
      redirect_uri: request.redirectUri,
    })
    fetch(`${oauthServerUrl}/client?${params}`)
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'This app is not registered with SKOOLchat.')
        setClientName(result.name)
      })
      .catch((err) => setError(err.message))
  }, [request])

  const approve = async () => {
    if (!request || !clientName) return
    setLoading(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Your session expired. Please sign in again.')

      const response = await fetch(`${oauthServerUrl}/authorize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          client_id: request.clientId,
          redirect_uri: request.redirectUri,
          state: request.state,
          code_challenge: request.codeChallenge,
          code_challenge_method: 'S256',
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'SKOOLchat could not approve this sign-in.')
      window.location.assign(result.redirect_url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SKOOLchat could not approve this sign-in.')
      setLoading(false)
    }
  }

  const cancel = () => {
    if (!request || !clientName) {
      window.history.replaceState({}, '', window.location.pathname)
      window.location.reload()
      return
    }
    const target = new URL(request.redirectUri)
    target.searchParams.set('error', 'access_denied')
    target.searchParams.set('state', request.state)
    window.location.assign(target)
  }

  const displayName = profile.displayName || profile.username

  return (
    <main className="size-full bg-bg flex items-center justify-center relative overflow-hidden px-4">
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: 'linear-gradient(#F0EEE8 1px, transparent 1px), linear-gradient(90deg, #F0EEE8 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <section className="relative w-full max-w-[420px] border border-border bg-surface rounded-xl p-6">
        <div className="flex items-baseline mb-8">
          <span className="text-2xl font-semibold tracking-tight text-fg">SKOOL</span>
          <span className="text-2xl font-semibold tracking-tight text-accent">chat</span>
        </div>

        <p className="text-[11px] font-medium text-fg-muted uppercase tracking-widest mb-2">Sign in with SKOOLchat</p>
        <h1 className="text-xl font-medium text-fg mb-2">
          {clientName ? `Continue to ${clientName}?` : 'Checking this app…'}
        </h1>
        <p className="text-sm text-fg-muted leading-relaxed mb-6">
          This will share your SKOOLchat user ID and public profile. It will never share your password or messages.
        </p>

        <div className="flex items-center gap-3 bg-surface-2 border border-border rounded-lg p-3 mb-6">
          <div
            className="size-10 rounded-full flex items-center justify-center text-lg shrink-0 overflow-hidden"
            style={{ backgroundColor: profile.avatarColor || '#B3241F' }}
          >
            {profile.avatarUrl
              ? <img src={profile.avatarUrl} alt="" decoding="async" className="size-full object-cover" />
              : profile.avatarEmoji || displayName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-fg truncate">{displayName}</p>
            <p className="text-xs text-fg-muted truncate">@{profile.username}</p>
          </div>
        </div>

        {error && (
          <div className="bg-accent/10 border border-accent/20 rounded-lg px-3 py-2.5 mb-4">
            <p className="text-accent text-xs leading-relaxed">{error}</p>
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={cancel}
            className="flex-1 border border-border hover:bg-surface-2 text-fg text-sm font-medium py-3 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={approve}
            disabled={loading || !clientName || !!error}
            className="flex-1 bg-accent hover:bg-accent-hover text-fg text-sm font-semibold py-3 rounded-lg transition-colors disabled:opacity-50"
          >
            {loading ? 'Continuing…' : 'Continue'}
          </button>
        </div>
      </section>
    </main>
  )
}
