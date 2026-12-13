import { useEffect, useState } from 'react'
import { api, type Suggestion } from '../lib/api'
import { supabase } from '../lib/supabase'
import suggestionSQL from '../../supabase/migrations/202610020009_suggestions.sql?raw'
import { Action, Copy } from './ModerationUI'

export default function SuggestionRequests({ isOwner = false }: { isOwner?: boolean }) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState<'pending' | 'history'>(isOwner ? 'pending' : 'history')

  const load = async () => {
    try {
      setSuggestions(await api.getSuggestions())
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load suggestions.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    const refresh = async () => {
      if (!active) return
      await load()
    }
    void refresh()
    const channel = supabase.channel('owner-suggestions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'suggestions' }, () => void refresh())
      .subscribe()
    const timer = window.setInterval(refresh, 15000)
    return () => {
      active = false
      window.clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [])

  const review = async (suggestion: Suggestion, approve: boolean) => {
    if (busy) return
    setBusy(suggestion.id)
    setError('')
    setNotice('')
    try {
      await api.reviewSuggestion(suggestion.id, approve)
      setNotice(approve ? 'Suggestion accepted.' : 'Suggestion denied.')
      await load()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not review this suggestion.')
    } finally {
      setBusy(null)
    }
  }

  const markAdded = async (suggestion: Suggestion) => {
    if (busy) return
    setBusy(suggestion.id)
    setError('')
    setNotice('')
    try {
      await api.markSuggestionAdded(suggestion.id)
      setNotice('Suggestion marked as added.')
      await load()
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : 'Could not mark this suggestion as added.')
    } finally {
      setBusy(null)
    }
  }

  const visible = suggestions.filter(suggestion =>
    tab === 'pending' ? suggestion.status === 'pending' : suggestion.status !== 'pending'
  )

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Copy heading>Suggestions</Copy>
        <Copy>
          {isOwner
            ? 'Review new ideas, then share accepted and denied decisions with everyone.'
            : 'See which community ideas have been accepted or denied by the owners.'}
        </Copy>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filter suggestions">
        {isOwner && (
          <Action aria-pressed={tab === 'pending'} tone={tab === 'pending' ? 'primary' : 'default'} onClick={() => setTab('pending')}>
            Pending ({suggestions.filter(suggestion => suggestion.status === 'pending').length})
          </Action>
        )}
        <Action aria-pressed={tab === 'history'} tone={tab === 'history' ? 'primary' : 'default'} onClick={() => setTab('history')}>
          Accepted &amp; denied
        </Action>
      </div>
      {error && (
        <div role="alert" className="space-y-2 rounded-lg border border-accent/40 bg-accent/10 p-3">
          <Copy className="text-red">{error}</Copy>
          {/suggestions|schema cache|does not exist|skool_(submit|review|mark)_suggestion/i.test(error) && (
            <>
              <Copy>Run the suggestion setup SQL in the Supabase SQL Editor.</Copy>
              <Action onClick={async () => {
                try {
                  await navigator.clipboard.writeText(suggestionSQL)
                  setCopied(true)
                } catch {
                  setError('Clipboard unavailable.')
                }
              }}>
                {copied ? 'SQL copied' : 'Copy suggestion setup SQL'}
              </Action>
            </>
          )}
        </div>
      )}
      {notice && <div role="status"><Copy className="text-green">{notice}</Copy></div>}
      {loading ? (
        <Copy>Loading suggestions…</Copy>
      ) : !error && visible.length === 0 ? (
        <div className="space-y-1 rounded-xl border border-border bg-surface-2 p-5">
          <Copy className="font-medium text-fg">{tab === 'pending' ? 'All caught up' : 'No decisions yet'}</Copy>
          <Copy>{tab === 'pending' ? 'New ideas submitted with /suggestion will appear here.' : 'Accepted and denied suggestions will appear here for everyone.'}</Copy>
        </div>
      ) : null}
      {visible.map(suggestion => (
        <div key={suggestion.id} className="space-y-3 rounded-xl border border-border bg-surface-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <Copy className="font-semibold text-fg break-all">@{suggestion.submitter_username}</Copy>
              <Copy className="text-xs">{new Date(suggestion.created_at).toLocaleString()}</Copy>
            </div>
            <span className={`rounded-full px-2 py-1 text-xs ${
              suggestion.added_at
                ? 'bg-green/20 text-green'
                : suggestion.status === 'approved'
                ? 'bg-green/15 text-green'
                : suggestion.status === 'declined'
                  ? 'bg-surface-3 text-fg-muted'
                  : 'bg-fg/10 text-fg'
            }`}>
              {suggestion.added_at ? 'Added' : suggestion.status === 'approved' ? 'Accepted' : suggestion.status === 'declined' ? 'Denied' : 'Pending'}
            </span>
          </div>
          <Copy className="whitespace-pre-wrap break-words text-fg">{suggestion.content}</Copy>
          {isOwner && suggestion.status === 'pending' && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              <Action disabled={!!busy} onClick={() => void review(suggestion, false)}>
                {busy === suggestion.id ? 'Reviewing…' : 'Deny'}
              </Action>
              <Action tone="primary" disabled={!!busy} onClick={() => void review(suggestion, true)}>
                {busy === suggestion.id ? 'Reviewing…' : 'Accept'}
              </Action>
            </div>
          )}
          {isOwner && suggestion.status === 'approved' && !suggestion.added_at && (
            <div className="flex justify-end border-t border-border pt-3">
              <Action tone="primary" disabled={!!busy} onClick={() => void markAdded(suggestion)}>
                {busy === suggestion.id ? 'Marking…' : 'Mark as added'}
              </Action>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
