import { useState } from 'react'
import { api } from '../lib/api'
import { Action, Copy, ModerationModal, ReasonField, ReasonOption, ReasonSelect } from './ModerationUI'

const REASONS = ['Harassment or bullying', 'Hate speech', 'Spam or scams', 'Inappropriate content', 'Other']

export default function ReportModal({ username, onClose }: { username: string; onClose: () => void }) {
  const [category, setCategory] = useState(REASONS[0])
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (submitting || reason.trim().length < 10) return
    setSubmitting(true)
    setError('')
    try {
      await api.submitReport(username, category, reason.trim())
      setSubmitted(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit your report. Please try again.')
    } finally { setSubmitting(false) }
  }
  return (
    <ModerationModal titleId="report-title" onClose={submitting ? undefined : onClose}>
      <div className="space-y-2">
        <div id="report-title"><Copy heading>{submitted ? 'Report submitted' : `Report @${username}`}</Copy></div>
        <Copy>{submitted ? 'Your report was sent privately to the owners. They will review it before deciding whether to ban this user.' : 'Help keep SKOOLchat safe. Tell the owners what happened; submitting a report does not automatically ban anyone.'}</Copy>
      </div>
      {!submitted && <>
        <div className="space-y-2">
          <Copy className="font-medium text-fg">Reason for reporting</Copy>
          <ReasonSelect aria-label="Reason for reporting" value={category} onChange={e => setCategory(e.target.value)} disabled={submitting}>
            {REASONS.map(item => <ReasonOption key={item} value={item}>{item}</ReasonOption>)}
          </ReasonSelect>
        </div>
        <div className="space-y-2">
          <Copy className="font-medium text-fg">What happened?</Copy>
          <ReasonField aria-label="Report details" placeholder="Include context so an owner can review your report…" value={reason} onChange={e => setReason(e.target.value)} maxLength={2000} disabled={submitting} />
          <Copy className="text-xs">At least 10 characters · {reason.length}/2000</Copy>
        </div>
        {error && <div role="alert"><Copy className="text-red">{error}</Copy></div>}
      </>}
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Action onClick={onClose} disabled={submitting}>{submitted ? 'Done' : 'Cancel'}</Action>
        {!submitted && <Action tone="danger" onClick={submit} disabled={submitting || reason.trim().length < 10}>{submitting ? 'Submitting…' : 'Submit report'}</Action>}
      </div>
    </ModerationModal>
  )
}
