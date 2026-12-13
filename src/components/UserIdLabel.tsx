import { useState } from 'react'

export default function UserIdLabel({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  return (
    <div className={compact ? 'mt-0.5' : ''}>
      {!compact && <p className="text-xs text-[var(--color-fg-muted)]">User ID</p>}
      <div className="flex items-center gap-2">
        <p className={`min-w-0 flex-1 break-all font-mono text-[var(--color-fg-dim)] ${compact ? 'text-[10px]' : 'mt-0.5 text-xs'}`}>
          {compact ? `ID: ${userId}` : userId}
        </p>
        <button
          onClick={async () => {
            setError('')
            try {
              await navigator.clipboard.writeText(userId)
              setCopied(true)
              window.setTimeout(() => setCopied(false), 2000)
            } catch {
              setError('Could not copy.')
            }
          }}
          className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-medium transition-colors ${
            copied
              ? 'bg-green-500/15 text-green-300'
              : 'bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
          }`}
          aria-label="Copy User ID"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {error && <p className="mt-1 text-[10px] text-red-400">{error}</p>}
    </div>
  )
}
