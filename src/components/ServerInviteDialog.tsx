import { useState } from 'react'
import { api } from '../lib/api'

export function serverInviteUrl(code: string) {
  return new URL(`/invite/${encodeURIComponent(code)}`, window.location.origin).toString()
}

export default function ServerInviteDialog({
  serverId,
  serverName,
  onClose,
  onCreated,
}: {
  serverId: string
  serverName: string
  onClose: () => void
  onCreated?: () => void
}) {
  const [customCode, setCustomCode] = useState('')
  const [expiration, setExpiration] = useState('168')
  const [createdCode, setCreatedCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const createInvite = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const code = await api.createServerInvite(
        serverId,
        expiration === 'never' ? null : Number(expiration),
        customCode,
      )
      setCreatedCode(code)
      onCreated?.()
      try {
        await navigator.clipboard.writeText(serverInviteUrl(code))
        setCopied(true)
      } catch {
        setCopied(false)
      }
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create this invite.')
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async () => {
    await navigator.clipboard.writeText(serverInviteUrl(createdCode))
    setCopied(true)
  }

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Invite people to ${serverName}`}
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-fg">Invite people</h2>
            <p className="mt-1 text-sm text-fg-muted">Create an invite to {serverName}.</p>
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
        </div>

        {createdCode ? (
          <div className="mt-5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-fg-muted">Your invite link</p>
            <div className="mt-2 rounded-xl border border-border bg-bg p-3">
              <p className="break-all font-mono text-sm text-fg">{serverInviteUrl(createdCode)}</p>
            </div>
            <p className="mt-2 text-xs text-fg-muted">{copied ? 'Copied to your clipboard.' : 'Copy this link and send it to anyone you want to invite.'}</p>
            {error && <p className="mt-3 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg">Done</button>
              <button onClick={() => void copyLink().catch(() => setError('Could not copy the link.'))} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white">
                {copied ? 'Copy again' : 'Copy link'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={createInvite} className="mt-5 space-y-4">
            <div>
              <label className="mb-2 block text-[11px] font-semibold uppercase tracking-widest text-fg-muted">Custom link ending <span className="font-normal normal-case tracking-normal">(optional)</span></label>
              <div className="flex overflow-hidden rounded-xl border border-border bg-bg focus-within:border-accent">
                <span className="flex items-center border-r border-border px-3 text-xs text-fg-dim">/invite/</span>
                <input
                  value={customCode}
                  onChange={event => setCustomCode(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32))}
                  minLength={3}
                  maxLength={32}
                  pattern="[a-z0-9][a-z0-9_-]{2,31}"
                  placeholder="leave blank for random"
                  className="min-w-0 flex-1 bg-transparent px-3 py-3 font-mono text-sm text-fg outline-none placeholder:font-sans placeholder:text-fg-dim"
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-fg-muted">
                Use 3–32 letters, numbers, hyphens, or underscores. Custom links are unique across SKOOLchat and stay yours until this invite is changed or deleted.
              </p>
            </div>
            <div>
              <label className="mb-2 block text-[11px] font-semibold uppercase tracking-widest text-fg-muted">Expires after</label>
              <select value={expiration} onChange={event => setExpiration(event.target.value)} className="w-full rounded-xl border border-border bg-bg px-3 py-3 text-sm text-fg outline-none focus:border-accent">
                <option value="24">1 day</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
                <option value="never">Never</option>
              </select>
            </div>
            {error && <p className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="rounded-lg px-4 py-2.5 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg">Cancel</button>
              <button disabled={busy} className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {busy ? 'Creating…' : 'Create invite'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
