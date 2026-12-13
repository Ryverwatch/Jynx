import { useEffect, useState } from 'react'
import type { Profile } from '../App'
import { api, type InvitePreview } from '../lib/api'

export function getInviteCode() {
  const match = window.location.pathname.match(/^\/invite\/([A-Za-z0-9_-]+)\/?$/)
  return match?.[1] || null
}

export default function InvitePage({ profile }: { profile: Profile }) {
  const code = getInviteCode()!
  const [invite, setInvite] = useState<InvitePreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.previewServerInvite(code)
      .then(result => {
        if (!result) setError('This invite is invalid or has expired.')
        else setInvite(result)
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [code])

  const join = async () => {
    setJoining(true)
    setError('')
    try {
      const serverId = await api.joinServerInvite(code)
      localStorage.setItem('skoolchat_active_server', serverId)
      window.history.replaceState({}, '', '/')
      window.location.reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join this server.')
      setJoining(false)
    }
  }

  return (
    <main className="flex size-full items-center justify-center bg-bg p-4">
      <section className="w-full max-w-md rounded-xl border border-border bg-surface p-6 text-center">
        {loading ? (
          <p className="text-sm text-fg-muted">Checking invite…</p>
        ) : invite ? (
          <>
            <div className="mx-auto mb-4 flex size-20 items-center justify-center rounded-3xl text-2xl font-semibold text-white" style={{ backgroundColor: invite.icon_color }}>
              {invite.server_name.slice(0, 2).toUpperCase()}
            </div>
            <p className="text-xs uppercase tracking-widest text-fg-muted">You’ve been invited to join</p>
            <h1 className="mt-2 text-2xl font-medium text-fg">{invite.server_name}</h1>
            <p className="mt-2 text-sm text-fg-muted">{invite.member_count} {invite.member_count === 1 ? 'member' : 'members'}</p>
            <div className="mt-5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left">
              <p className="text-xs text-fg-muted">Joining as</p>
              <p className="mt-0.5 text-sm font-medium text-fg">{profile.displayName || profile.username} <span className="font-normal text-fg-muted">@{profile.username}</span></p>
            </div>
            <button onClick={join} disabled={joining} className="mt-4 w-full rounded-lg bg-accent py-3 text-sm font-semibold text-fg disabled:opacity-50">
              {joining ? 'Joining…' : `Join ${invite.server_name}`}
            </button>
          </>
        ) : null}
        {error && <p className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {!loading && !invite && <button onClick={() => { window.history.replaceState({}, '', '/'); window.location.reload() }} className="mt-4 text-sm text-fg-muted hover:text-fg">Back to SKOOLchat</button>}
      </section>
    </main>
  )
}
