import { useEffect, useState } from 'react'
import { api, type Report } from '../lib/api'
import { supabase } from '../lib/supabase'
import moderationSQL from '../../supabase/migrations/202607190001_reporting_and_bans.sql?raw'
import { Action, Copy } from './ModerationUI'

export default function BanRequests() {
  const [reports, setReports] = useState<Report[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [tab, setTab] = useState<'pending' | 'history'>('pending')
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const rows = await api.getReports()
        if (active) { setReports(rows); setError('') }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Could not load ban requests.')
      } finally { if (active) setLoading(false) }
    }
    void load()
    const channel = supabase.channel('owner-ban-reports')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, () => void load())
      .subscribe()
    const timer = window.setInterval(load, 15000)
    return () => { active = false; clearInterval(timer); void supabase.removeChannel(channel) }
  }, [])

  const review = async (report: Report, accept: boolean) => {
    if (busy) return
    setBusy(report.id)
    setError('')
    setNotice('')
    try {
      await api.reviewReport(report.id, accept)
      setConfirmId(null)
      setNotice(accept ? `@${report.target_username} has been banned.` : `Report for @${report.target_username} declined.`)
      setReports(await api.getReports())
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not review this request.') }
    finally { setBusy(null) }
  }
  const visible = reports.filter(r => tab === 'pending' ? r.status === 'pending' : r.status !== 'pending')
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Copy heading>Ban Reports</Copy>
        <Copy>Owner-only review queue. Read each report before taking action. Owners cannot be reported or banned.</Copy>
      </div>
      <div className="flex gap-2" aria-label="Filter reports">
        <Action aria-pressed={tab === 'pending'} tone={tab === 'pending' ? 'primary' : 'default'} onClick={() => setTab('pending')}>Pending ({reports.filter(r => r.status === 'pending').length})</Action>
        <Action aria-pressed={tab === 'history'} tone={tab === 'history' ? 'primary' : 'default'} onClick={() => setTab('history')}>History</Action>
      </div>
      {error && <div role="alert" className="rounded-lg border border-accent/40 bg-accent/10 p-3 space-y-2">
        <Copy className="text-red">{error}</Copy>
        {/reports|schema cache|does not exist|skool_review_report/i.test(error) && <>
          <Copy>The reporting migration must be run in the Supabase SQL Editor.</Copy>
          <Action onClick={async () => { try { await navigator.clipboard.writeText(moderationSQL); setCopied(true) } catch { setError('Clipboard unavailable. Open supabase/migrations/202607190001_reporting_and_bans.sql and copy its contents.') } }}>{copied ? 'SQL copied' : 'Copy reporting setup SQL'}</Action>
        </>}
      </div>}
      {notice && <div role="status"><Copy className="text-green">{notice}</Copy></div>}
      {loading ? <Copy>Loading requests…</Copy> : !error && visible.length === 0 ? <div className="rounded-xl border border-border bg-surface-2 p-5 space-y-1"><Copy className="font-medium text-fg">{tab === 'pending' ? 'All caught up' : 'No reviewed reports yet'}</Copy><Copy>{tab === 'pending' ? 'New reports submitted with /report username will appear here.' : 'Accepted and declined requests will be kept here.'}</Copy></div> : null}
      {visible.map(report => <div key={report.id} className="rounded-xl border border-border bg-surface-2 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div><Copy className="font-semibold text-fg break-all">@{report.target_username}</Copy><Copy className="text-xs">Reported by @{report.reporter_username}</Copy></div>
          <span className={`rounded-full px-2 py-1 text-xs ${report.status === 'accepted' ? 'bg-accent/15 text-red' : 'bg-surface-3 text-fg-muted'}`}>{report.status === 'accepted' ? 'Banned' : report.status === 'declined' ? 'Declined' : 'Pending'}</span>
        </div>
        <Copy className="text-xs">{new Date(report.created_at).toLocaleString()}</Copy>
        <div className="space-y-1 border-t border-border pt-3">
          <Copy className="font-medium text-fg">{report.category}</Copy>
          <Copy className="whitespace-pre-wrap break-words">{report.reason}</Copy>
        </div>
        {report.status === 'pending' && <>
          {confirmId === report.id && <Copy className="text-red">Ban @{report.target_username}? They will lose access to SKOOLchat. This takes effect immediately.</Copy>}
          <div className="flex flex-wrap justify-end gap-2">
            {confirmId === report.id ? <><Action disabled={!!busy} onClick={() => setConfirmId(null)}>Cancel</Action><Action tone="danger" disabled={!!busy} onClick={() => review(report, true)}>{busy === report.id ? 'Banning…' : 'Confirm ban'}</Action></> : <><Action disabled={!!busy} onClick={() => review(report, false)}>{busy === report.id ? 'Reviewing…' : 'Decline'}</Action><Action tone="danger" disabled={!!busy || !report.target_id} onClick={() => setConfirmId(report.id)}>Accept & ban</Action></>}
          </div>
        </>}
      </div>)}
    </div>
  )
}
