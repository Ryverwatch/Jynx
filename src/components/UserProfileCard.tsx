import { useCallback, useEffect, useState } from 'react'
import { api, type Friendship, type ProfileLabelContext, type SkoolRealPreview } from '../lib/api'
import VerifiedBadge from './VerifiedBadge'
import UserIdLabel from './UserIdLabel'
import ServerTagBadge from './ServerTagBadge'

export interface PublicProfile {
  userId: string
  username: string
  displayName?: string
  avatarColor?: string
  avatarEmoji?: string
  avatarUrl?: string
  bio?: string
  bannerColor?: string
  bannerUrl?: string
  createdAt?: string
  isAdmin: boolean
  isOwner: boolean
  isVerified: boolean
  isBanned?: boolean
  isBot?: boolean
  canBePinged?: boolean
  serverTag?: string
  serverTagColor?: string
  serverTagServerName?: string
  isServerOwner?: boolean
}

function initials(name: string) {
  return name.slice(0, 2).toUpperCase()
}

const USER_LABELS = [
  'friend', 'best friend', 'close friend', 'boyfriend', 'girlfriend', 'partner',
  'crush', 'sibling', 'brother', 'sister', 'cousin', 'classmate', 'teammate',
  'study buddy', 'gaming buddy', 'roommate', 'neighbor', 'coworker', 'teacher',
  'student', 'mentor', 'mentee', 'acquaintance', 'mutual', 'favorite person',
  'trusted', 'family friend', 'ex', 'rival', 'other',
]

export default function UserProfileCard({
  profile,
  currentUserId,
  onClose,
  onOpenReal,
  onMessage,
  isOnline = false,
}: {
  profile: PublicProfile
  currentUserId: string
  onClose: () => void
  onOpenReal?: (realId: string) => void
  onMessage?: (profile: PublicProfile) => void
  isOnline?: boolean
}) {
  const [latestReal, setLatestReal] = useState<SkoolRealPreview | null>(null)
  const [realLoading, setRealLoading] = useState(!profile.isBot)
  const [labelContext, setLabelContext] = useState<ProfileLabelContext>({ outgoingLabel: null, incomingLabel: null, publicPartners: [] })
  const [labelSaving, setLabelSaving] = useState(false)
  const [friendship, setFriendship] = useState<Friendship | null>(null)
  const [friendshipLoading, setFriendshipLoading] = useState(!profile.isBot && profile.userId !== currentUserId)
  const [friendshipError, setFriendshipError] = useState('')

  const loadFriendship = useCallback(async () => {
    if (profile.isBot || profile.userId === currentUserId) {
      setFriendship(null)
      setFriendshipLoading(false)
      return
    }
    setFriendshipLoading(true)
    try {
      const friendships = await api.getFriendships()
      setFriendship(friendships.find(item =>
        item.requesterId === profile.userId || item.addresseeId === profile.userId
      ) || null)
    } finally {
      setFriendshipLoading(false)
    }
  }, [currentUserId, profile.isBot, profile.userId])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  useEffect(() => {
    let active = true
    if (profile.isBot) {
      setLatestReal(null)
      setRealLoading(false)
      return
    }
    setRealLoading(true)
    api.getLatestSkoolRealForUser(profile.userId)
      .then(real => {
        if (active) setLatestReal(real)
      })
      .catch(() => {
        if (active) setLatestReal(null)
      })
      .finally(() => {
        if (active) setRealLoading(false)
      })
    return () => { active = false }
  }, [profile.isBot, profile.userId])

  useEffect(() => {
    setLabelContext({ outgoingLabel: null, incomingLabel: null, publicPartners: [] })
    if (profile.isBot) return
    api.getProfileLabelContext(profile.userId).then(setLabelContext).catch(() => {})
  }, [profile.isBot, profile.userId])

  useEffect(() => {
    setFriendshipError('')
    void loadFriendship().catch(() => setFriendshipError('Friend status is temporarily unavailable.'))
  }, [loadFriendship])

  const saveLabel = async (label: string) => {
    setLabelSaving(true)
    try {
      await api.setUserLabel(profile.userId, label || null)
      setLabelContext(await api.getProfileLabelContext(profile.userId))
    } finally {
      setLabelSaving(false)
    }
  }

  const name = profile.displayName || profile.username
  const incomingRequest = friendship?.status === 'pending' && friendship.addresseeId === currentUserId
  const outgoingRequest = friendship?.status === 'pending' && friendship.requesterId === currentUserId
  const isFriend = friendship?.status === 'accepted'
  const memberSince = profile.createdAt
    ? new Date(profile.createdAt).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
    : null
  const friendsSince = isFriend
    ? new Date(friendship.createdAt).toLocaleDateString([], { month: 'short', year: 'numeric' })
    : null

  const updateFriendship = async (action: 'send' | 'accept' | 'remove') => {
    if (friendshipLoading) return
    setFriendshipError('')
    setFriendshipLoading(true)
    try {
      if (action === 'send') {
        await api.sendFriendRequest(profile.userId)
      } else if (action === 'accept') {
        await api.acceptFriendRequest(profile.userId)
      } else if (friendship) {
        await api.removeFriendship(friendship.requesterId, friendship.addresseeId)
      }
      await loadFriendship()
    } catch (cause) {
      setFriendshipError(cause instanceof Error ? cause.message : 'Could not update this friendship.')
      setFriendshipLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-5 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name}'s profile`}
        className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div
          className="h-28 bg-cover bg-center"
          style={{
            backgroundColor: profile.bannerColor || 'var(--color-accent)',
            backgroundImage: profile.bannerUrl ? `url("${profile.bannerUrl}")` : undefined,
          }}
        />
        <div className="relative px-5 pb-5">
          <div className="-mt-11 mb-3 w-fit rounded-full border-4 border-[var(--color-surface)] bg-[var(--color-surface)] relative">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt="" loading="lazy" decoding="async" className="size-20 rounded-full object-cover" />
            ) : (
              <div
                className="size-20 rounded-full flex items-center justify-center text-2xl font-semibold text-white"
                style={{ backgroundColor: profile.isBot ? '#6C5CE7' : profile.avatarColor || 'var(--color-accent)' }}
              >
                {profile.isBot ? 'AI' : profile.avatarEmoji || initials(profile.username)}
              </div>
            )}
            {!profile.isBot && (
              <span
                className={`absolute bottom-1 right-0 size-4 rounded-full border-[3px] border-[var(--color-surface)] ${isOnline ? 'bg-emerald-400' : 'bg-[var(--color-fg-dim)]'}`}
                title={isOnline ? 'Online now' : 'Offline'}
                aria-label={isOnline ? 'Online now' : 'Offline'}
              />
            )}
          </div>

          <button
            onClick={onClose}
            aria-label="Close profile"
            className="absolute right-4 top-3 rounded-full bg-black/30 p-1.5 text-white/70 hover:text-white transition-colors"
          >
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xl font-semibold text-[var(--color-fg)]">{name}</p>
              <VerifiedBadge verified={profile.isVerified} className="size-5" />
              <ServerTagBadge tag={profile.serverTag} color={profile.serverTagColor} title={profile.serverTagServerName} />
              {profile.isServerOwner && <span title="Server Owner" aria-label="Server Owner">👑</span>}
              {profile.isBot && <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">BOT</span>}
              {profile.isBanned && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">BANNED</span>}
            </div>
            <p className="font-mono text-sm text-[var(--color-fg-muted)]">@{profile.username}</p>
            {!profile.isBot && <UserIdLabel userId={profile.userId} compact />}
            {!profile.isBot && (
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span className={`size-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-[var(--color-fg-dim)]'}`} />
                <span className={isOnline ? 'text-emerald-300' : 'text-[var(--color-fg-muted)]'}>
                  {isOnline ? 'Active now' : 'Offline'}
                </span>
                {isFriend && <span className="text-[var(--color-fg-dim)]">Connected {friendsSince}</span>}
              </div>
            )}
          </div>

          {!profile.isBot && profile.userId !== currentUserId && (
            <div className="mt-4 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => onMessage?.(profile)}
                  className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Message
                </button>
                <button
                  onClick={() => void updateFriendship(incomingRequest ? 'accept' : friendship ? 'remove' : 'send')}
                  disabled={friendshipLoading}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                    incomingRequest
                      ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20'
                      : isFriend
                        ? 'border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-fg)] hover:border-red-400/50 hover:text-red-300'
                        : outgoingRequest
                          ? 'border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:text-red-300'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-fg)] hover:border-[var(--color-accent)]'
                  }`}
                >
                  {friendshipLoading
                    ? 'Updating...'
                    : incomingRequest
                      ? 'Accept request'
                      : isFriend
                        ? 'Remove friend'
                        : outgoingRequest
                          ? 'Cancel request'
                          : 'Add friend'}
                </button>
              </div>
              <select
                value={labelContext.outgoingLabel || ''}
                onChange={event => void saveLabel(event.target.value)}
                disabled={labelSaving}
                aria-label={`Label @${profile.username}`}
                className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm capitalize text-fg outline-none focus:border-accent disabled:opacity-50"
              >
                <option value="">No label</option>
                {USER_LABELS.map(label => <option key={label} value={label}>{label}</option>)}
              </select>
              {friendshipError && <p className="text-xs text-red-400">{friendshipError}</p>}
            </div>
          )}

          {!profile.isBot && labelContext.incomingLabel && profile.userId !== currentUserId && (
            <p className="mt-3 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-fg-muted">
              <strong className="text-fg">@{profile.username}</strong> has labeled you as <strong className="capitalize text-fg">{labelContext.incomingLabel}</strong>.
            </p>
          )}

          {!!labelContext.publicPartners.length && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {labelContext.publicPartners.map(partner => (
                <span key={partner.userId} className="rounded-full bg-pink-500/15 px-2.5 py-1 text-xs font-medium text-pink-300">
                  Dating @{partner.username}
                </span>
              ))}
            </div>
          )}

          {(profile.isOwner || profile.isAdmin) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.isOwner && <span className="rounded-full bg-yellow-500/15 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-yellow-300">Owner</span>}
              {profile.isAdmin && !profile.isOwner && <span className="rounded-full bg-red-500/15 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-red-300">Admin</span>}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]/40 p-4 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">About me</p>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--color-fg)]">
                {profile.bio || (profile.isBot ? 'The SKOOLchat AI assistant.' : 'No bio yet.')}
              </p>
            </div>
            {memberSince && !profile.isBot && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Member since</p>
                <p className="mt-1 text-sm text-[var(--color-fg)]">{memberSince}</p>
              </div>
            )}
          </div>

          {!profile.isBot && (
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Latest SKOOLreal</p>
                {latestReal && <span className="text-[10px] text-[var(--color-fg-dim)]">{latestReal.views.toLocaleString()} views</span>}
              </div>
              {realLoading ? (
                <div className="h-24 animate-pulse rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]/50" />
              ) : latestReal ? (
                <button
                  onClick={() => onOpenReal?.(latestReal.id)}
                  className="group flex w-full overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] text-left transition-colors hover:border-[var(--color-accent)]"
                >
                  {latestReal.youtube_video_id ? (
                    <img
                      src={`https://i.ytimg.com/vi/${latestReal.youtube_video_id}/hqdefault.jpg`}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-24 w-28 shrink-0 bg-black object-cover"
                    />
                  ) : (
                    <video
                      src={`${latestReal.video_url}#t=0.1`}
                      muted
                      playsInline
                      preload="none"
                      className="h-24 w-28 shrink-0 bg-black object-cover"
                    />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col justify-center p-3">
                    <span className="line-clamp-2 text-sm font-medium leading-snug text-[var(--color-fg)]">
                      {latestReal.caption || 'Untitled SKOOLreal'}
                    </span>
                    <span className="mt-1.5 text-[10px] text-[var(--color-fg-muted)]">
                      {new Date(latestReal.created_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                    <span className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-accent-hover)]">
                      Open in SKOOLreals
                    </span>
                  </span>
                </button>
              ) : (
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]/40 px-4 py-5 text-center text-xs text-[var(--color-fg-muted)]">
                  No SKOOLreals posted yet.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
