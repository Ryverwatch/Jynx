import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Ban } from '../lib/api'
import { Action, Copy, ModerationModal } from './ModerationUI'

export default function BannedNotice({ ban }: { ban: Ban }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signOut = async () => {
    setBusy(true)
    const { error } = await supabase.auth.signOut()
    if (error) { setError(error.message); setBusy(false) }
  }
  return (
    <div className="size-full bg-bg">
      <ModerationModal titleId="banned-title">
        <div className="rounded-full bg-accent/15 text-red w-12 h-12 flex items-center justify-center" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-6"><circle cx="12" cy="12" r="9" /><path d="m6 6 12 12" /></svg>
        </div>
        <div className="space-y-2">
          <div id="banned-title"><Copy heading>You've been banned</Copy></div>
          <Copy>An owner reviewed a report and banned your account from SKOOLchat. You can no longer access chat or voice channels.</Copy>
        </div>
        <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-2">
          <Copy className="text-xs uppercase tracking-wide">Reason</Copy>
          <Copy className="text-fg whitespace-pre-wrap break-words">{ban.reason}</Copy>
          <Copy className="text-xs">{new Date(ban.created_at).toLocaleString()}</Copy>
        </div>
        <Copy>If you believe this was a mistake, contact a server owner outside SKOOLchat.</Copy>
        {error && <div role="alert"><Copy className="text-red">{error}</Copy></div>}
        <Action tone="danger" className="w-full" onClick={signOut} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</Action>
      </ModerationModal>
    </div>
  )
}
