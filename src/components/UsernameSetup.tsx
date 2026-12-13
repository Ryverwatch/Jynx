import { useState, useEffect, useRef } from 'react'
import { api } from '../lib/api'

interface Props {
  onClaimed: (profile: { username: string; userId: string; isAdmin: boolean; isOwner: boolean }) => void
}

type AvailStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid'

export default function UsernameSetup({ onClaimed }: Props) {
  const [username, setUsername] = useState('')
  const [status, setStatus] = useState<AvailStatus>('idle')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)

    const clean = username.trim().toLowerCase()
    if (!clean) { setStatus('idle'); return }

    if (!/^[a-z0-9_!]{3,20}$/.test(clean)) {
      setStatus('invalid')
      return
    }

    setStatus('checking')
    debounceRef.current = setTimeout(async () => {
      try {
        const { available } = await api.checkUsername(clean)
        setStatus(available ? 'available' : 'taken')
      } catch {
        setStatus('idle')
      }
    }, 450)

    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [username])

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault()
    if (status !== 'available' || loading) return
    setError('')
    setLoading(true)
    try {
      const profile = await api.claimUsername(username.trim())
      onClaimed(profile)
    } catch (err: any) {
      setError(err.message || 'Failed to claim username')
    } finally {
      setLoading(false)
    }
  }

  const statusColor = {
    idle: 'text-fg-muted',
    checking: 'text-fg-muted',
    available: 'text-green-500',
    taken: 'text-accent',
    invalid: 'text-fg-muted',
  }[status]

  const statusText = {
    idle: '',
    checking: 'Checking…',
    available: '✓ Available',
    taken: '✗ Already taken',
    invalid: 'Letters, numbers, underscores, or ! (3–20 chars)',
  }[status]

  return (
    <div className="size-full bg-bg flex items-center justify-center p-8">
      <div className="w-full max-w-sm">
        <div className="mb-10">
          <span className="text-2xl font-semibold text-fg">SKOOL</span>
          <span className="text-2xl font-semibold text-accent">chat</span>
        </div>

        <h1 className="text-lg font-medium text-fg mb-1">Choose your username</h1>
        <p className="text-sm text-fg-muted mb-8">
          This is how others will see you in SKOOLchat. Usernames are unique and can't be changed later. <span className="text-fg">Don't use your real name.</span>
        </p>

        <form onSubmit={handleClaim} className="space-y-4">
          <div>
            <div className="flex items-center bg-surface border border-border rounded overflow-hidden focus-within:border-fg-muted transition-colors">
              <span className="pl-3 text-fg-muted text-sm select-none">@</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={20}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="flex-1 bg-transparent px-2 py-2.5 text-sm text-fg outline-none placeholder:text-fg-muted"
                placeholder="yourname"
              />
            </div>
            {statusText && (
              <p className={`text-xs mt-1.5 ${statusColor}`}>{statusText}</p>
            )}
          </div>

          {error && <p className="text-accent text-xs">{error}</p>}

          <button
            type="submit"
            disabled={status !== 'available' || loading}
            className="w-full bg-accent hover:bg-accent-hover text-fg text-sm font-medium py-2.5 rounded transition-colors disabled:opacity-40"
          >
            {loading ? 'Claiming…' : 'Claim username'}
          </button>
        </form>

        <p className="text-xs text-fg-muted mt-6 leading-relaxed">
          Only lowercase letters, numbers, underscores, and exclamation points. 3–20 characters.
        </p>
      </div>
    </div>
  )
}
