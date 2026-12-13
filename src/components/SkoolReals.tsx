import { useCallback, useEffect, useRef, useState } from 'react'
import type { Profile } from '../App'
import { api, type SkoolReal, type SkoolRealComment } from '../lib/api'
import { supabase } from '../lib/supabase'
import VerifiedBadge from './VerifiedBadge'
import UserIdLabel from './UserIdLabel'

interface Props {
  profile: Profile
  onOpenChannels: () => void
  focusRealId?: string | null
  onFocusHandled?: () => void
}

function MenuIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function HeartIcon({ filled, className = 'size-6' }: { filled: boolean; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    </svg>
  )
}

function CommentIcon() {
  return (
    <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />
    </svg>
  )
}

function ShareIcon() {
  return (
    <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4" />
    </svg>
  )
}

function VideoIcon() {
  return (
    <svg className="size-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m10 9 5 3-5 3Z" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

function CreatorAvatar({ reel, className = 'size-9' }: { reel: SkoolReal; className?: string }) {
  const name = reel.author.displayName || reel.username
  return reel.author.avatarUrl ? (
    <img src={reel.author.avatarUrl} alt={`${name}'s profile`} loading="lazy" decoding="async" className={`${className} rounded-full object-cover`} />
  ) : (
    <span
      className={`${className} flex items-center justify-center rounded-full text-sm font-semibold text-white`}
      style={{ backgroundColor: reel.author.avatarColor || 'var(--color-accent)' }}
      aria-hidden="true"
    >
      {reel.author.avatarEmoji || reel.username.slice(0, 2).toUpperCase()}
    </span>
  )
}

function postedAt(value: string) {
  return new Intl.DateTimeFormat([], {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(value))
}

function viewLabel(views: number) {
  return `${views.toLocaleString()} ${views === 1 ? 'view' : 'views'}`
}

function YouTubeReelMedia({
  reel,
  onView,
  className,
  paused = false,
}: {
  reel: SkoolReal
  onView: () => void
  className: string
  paused?: boolean
}) {
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (paused) setPlaying(false)
  }, [paused])

  if (reel.processing_status !== 'ready') {
    return (
      <div className={`${className} flex flex-col items-center justify-center bg-black px-6 text-center text-white`}>
        {reel.processing_status === 'processing' ? (
          <>
            <span className="mb-3 size-7 animate-spin rounded-full border-2 border-white/25 border-t-white" />
            <span className="text-sm font-semibold">YouTube is processing this video</span>
            <span className="mt-1 text-xs text-white/60">It will be playable here automatically.</span>
          </>
        ) : (
          <>
            <VideoIcon />
            <span className="mt-3 text-sm font-semibold">This video could not be processed</span>
            <span className="mt-1 text-xs text-white/60">The uploader can delete it and try again.</span>
          </>
        )}
      </div>
    )
  }

  if (!playing) {
    return (
      <button
        type="button"
        className={`${className} group relative overflow-hidden bg-black`}
        onClick={() => {
          setPlaying(true)
          onView()
        }}
        aria-label={`Play ${reel.caption || 'SKOOLreal'} in SKOOLchat`}
      >
        <img
          src={`https://i.ytimg.com/vi/${reel.youtube_video_id}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
        />
        <span className="absolute inset-0 bg-black/20 transition group-hover:bg-black/10" />
        <span className="absolute left-1/2 top-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--color-accent)] text-white shadow-2xl transition-transform group-hover:scale-105">
          <svg className="ml-1 size-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="m8 5 11 7-11 7Z" />
          </svg>
        </span>
      </button>
    )
  }

  return (
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${reel.youtube_video_id}?autoplay=1&playsinline=1&rel=0`}
      title={reel.caption || `SKOOLreal by ${reel.username}`}
      className={className}
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  )
}

function PostDetailsModal({
  reel,
  canDelete,
  onDelete,
  onClose,
}: {
  reel: SkoolReal
  canDelete: boolean
  onDelete: () => Promise<void>
  onClose: () => void
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="SKOOLreal details"
        className="w-full max-w-sm rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">SKOOLreal details</p>
            <h2 className="mt-2 text-lg font-semibold leading-snug text-[var(--color-fg)]">
              {reel.caption || 'Untitled SKOOLreal'}
            </h2>
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]" aria-label="Close details">
            <CloseIcon />
          </button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)]">Posted</p>
            <p className="mt-1.5 text-sm leading-snug text-[var(--color-fg)]">{postedAt(reel.created_at)}</p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)]">Views</p>
            <p className="mt-1.5 text-sm text-[var(--color-fg)]">{viewLabel(reel.views)}</p>
          </div>
        </div>
        {canDelete && (
          <div className="mt-4 border-t border-[var(--color-border)] pt-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)]">Post options</p>
            {confirmDelete ? (
              <div className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3">
                <p className="text-sm font-medium text-red-300">Delete this SKOOLreal permanently?</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--color-fg-muted)]">The video, likes, comments, and views will be removed. This cannot be undone.</p>
                {deleteError && <p className="mt-2 text-xs text-red-300">{deleteError}</p>}
                <div className="mt-3 flex justify-end gap-2">
                  <button disabled={deleting} onClick={() => setConfirmDelete(false)} className="rounded-lg px-3 py-2 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] disabled:opacity-50">
                    Cancel
                  </button>
                  <button
                    disabled={deleting}
                    onClick={async () => {
                      setDeleting(true)
                      setDeleteError('')
                      try {
                        await onDelete()
                      } catch (error) {
                        setDeleteError(error instanceof Error ? error.message : 'Could not delete this video.')
                        setDeleting(false)
                      }
                    }}
                    className="rounded-lg bg-red-500 px-3 py-2 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
                  >
                    {deleting ? 'Deleting…' : 'Delete permanently'}
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => setConfirmDelete(true)} className="mt-2 w-full rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-left text-sm font-medium text-red-300 hover:bg-red-500/15">
                Delete this SKOOLreal
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function CreatorProfileModal({
  creator,
  reels,
  onView,
  onClose,
}: {
  creator: SkoolReal
  reels: SkoolReal[]
  onView: (realId: string) => void
  onClose: () => void
}) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const name = creator.author.displayName || creator.username
  const memberSince = creator.author.createdAt
    ? new Date(creator.author.createdAt).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
    : null

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name}'s profile`}
        className="max-h-[92dvh] w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div
          className="h-24 bg-cover bg-center"
          style={{
            backgroundColor: creator.author.bannerColor || 'var(--color-accent)',
            backgroundImage: creator.author.bannerUrl ? `url("${creator.author.bannerUrl}")` : undefined,
          }}
        />
        <div className="relative border-b border-[var(--color-border)] px-5 pb-5">
          <div className="-mt-11 mb-3 w-fit rounded-full border-4 border-[var(--color-surface)] bg-[var(--color-surface)]">
            <CreatorAvatar reel={creator} className="size-20" />
          </div>
          <button onClick={onClose} className="absolute right-4 top-3 rounded-full bg-black/35 p-1.5 text-white/75 hover:text-white" aria-label="Close profile">
            <CloseIcon />
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-[var(--color-fg)]">{name}</h2>
            <VerifiedBadge verified={creator.author.isVerified} className="size-5" />
            {creator.author.isOwner && <span className="rounded-full bg-yellow-500/15 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-yellow-300">Owner</span>}
            {creator.author.isAdmin && !creator.author.isOwner && <span className="rounded-full bg-red-500/15 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-red-300">Admin</span>}
          </div>
          <p className="font-mono text-sm text-[var(--color-fg-muted)]">@{creator.username}</p>
          <UserIdLabel userId={creator.user_id} compact />
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--color-fg)]">
            {creator.author.bio || 'No bio yet.'}
          </p>
          {memberSince && <p className="mt-2 text-xs text-[var(--color-fg-muted)]">Member since {memberSince}</p>}
        </div>
        <div className="max-h-[52dvh] overflow-y-auto p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--color-fg)]">Posted videos</h3>
            <span className="text-xs text-[var(--color-fg-muted)]">{reels.length}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {reels.map(reel => (
              <article key={reel.id} className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]">
                {reel.youtube_video_id ? (
                  <YouTubeReelMedia
                    reel={reel}
                    onView={() => onView(reel.id)}
                    className="aspect-video w-full border-0"
                  />
                ) : (
                  <video
                    src={reel.video_url}
                    controls
                    playsInline
                    preload="none"
                    className="aspect-video w-full bg-black object-contain"
                    onPlay={() => onView(reel.id)}
                  />
                )}
                <div className="p-3">
                  <p className="line-clamp-2 text-sm font-medium text-[var(--color-fg)]">{reel.caption || 'Untitled SKOOLreal'}</p>
                  <p className="mt-1 text-[10px] text-[var(--color-fg-muted)]">{viewLabel(reel.views)} · {new Date(reel.created_at).toLocaleDateString()}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function ReelCard({
  reel,
  profile,
  onLike,
  onComment,
  onCommentLike,
  onView,
  onOpenDetails,
  onOpenProfile,
  paused,
}: {
  reel: SkoolReal
  profile: Profile
  onLike: (reel: SkoolReal) => void
  onComment: (realId: string, content: string, parentCommentId?: string | null) => Promise<void>
  onCommentLike: (realId: string, comment: SkoolRealComment) => void
  onView: (realId: string) => void
  onOpenDetails: (realId: string) => void
  onOpenProfile: (userId: string) => void
  paused: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const viewRecorded = useRef(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [replyingTo, setReplyingTo] = useState<{ parentId: string; username: string } | null>(null)
  const [commentError, setCommentError] = useState('')
  const [sending, setSending] = useState(false)
  const [copied, setCopied] = useState(false)
  const liked = reel.likes.includes(profile.userId)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.7 || paused) video.pause()
    }, { threshold: [0.7] })
    observer.observe(video)
    return () => observer.disconnect()
  }, [onView, paused, reel.id])

  const submitComment = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!comment.trim() || sending) return
    setSending(true)
    setCommentError('')
    try {
      await onComment(reel.id, comment, replyingTo?.parentId)
      setComment('')
      setReplyingTo(null)
    } catch (error) {
      setCommentError(error instanceof Error ? error.message : 'Could not post comment.')
    } finally {
      setSending(false)
    }
  }

  const topLevelComments = reel.comments.filter(item =>
    !item.parent_comment_id || !reel.comments.some(parent => parent.id === item.parent_comment_id)
  )
  const repliesFor = (commentId: string) => reel.comments.filter(item => item.parent_comment_id === commentId)
  const renderComment = (item: SkoolRealComment, isReply = false) => {
    const liked = item.likes.includes(profile.userId)
    const replyParentId = item.parent_comment_id || item.id
    return (
      <div key={item.id} className={isReply ? 'ml-5 border-l border-[var(--color-border)] pl-3' : ''}>
        <p className="text-xs font-semibold text-[var(--color-fg)]">@{item.username}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-[var(--color-fg-muted)]">{item.content}</p>
        <div className="mt-1 flex items-center gap-3">
          <button
            type="button"
            onClick={() => onCommentLike(reel.id, item)}
            className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors ${liked ? 'text-[var(--color-accent-hover)]' : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]'}`}
            aria-label={liked ? 'Unlike comment' : 'Like comment'}
          >
            <HeartIcon filled={liked} className="size-3.5" />
            {item.likes.length > 0 && <span>{item.likes.length}</span>}
          </button>
          <button
            type="button"
            onClick={() => {
              setReplyingTo({ parentId: replyParentId, username: item.username })
              setCommentError('')
            }}
            className="text-[11px] font-medium text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]"
          >
            Reply
          </button>
        </div>
      </div>
    )
  }

  const shareReel = async () => {
    const shareUrl = new URL('/', window.location.origin)
    shareUrl.searchParams.set('real', reel.id)
    const shareData = {
      title: 'SKOOLreal',
      text: reel.caption ? `@${reel.username}: ${reel.caption}` : `A SKOOLreal from @${reel.username}`,
      url: shareUrl.toString(),
    }

    try {
      if (navigator.share) {
        await navigator.share(shareData)
        return
      }
      await navigator.clipboard.writeText(shareUrl.toString())
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      try {
        await navigator.clipboard.writeText(shareUrl.toString())
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2000)
      } catch {
        // The browser may block both sharing and clipboard access.
      }
    }
  }

  return (
    <article data-real-id={reel.id} className="min-h-full snap-start flex items-center justify-center px-2 py-3 sm:p-6">
      <div className="relative h-[calc(100dvh-6.5rem)] min-h-[28rem] w-full max-w-md overflow-hidden rounded-2xl border border-[var(--color-border)] bg-black shadow-2xl">
        {reel.youtube_video_id ? (
          <YouTubeReelMedia
            reel={reel}
            paused={paused}
            className="size-full border-0"
            onView={() => {
              if (!viewRecorded.current) {
                viewRecorded.current = true
                onView(reel.id)
              }
            }}
          />
        ) : (
          <video
            ref={videoRef}
            src={reel.video_url}
            className="size-full object-contain"
            controls
            loop
            playsInline
            preload="none"
            onPlay={() => {
              if (!viewRecorded.current) {
                viewRecorded.current = true
                onView(reel.id)
              }
            }}
          />
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black via-black/65 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4 text-white">
          <div className="min-w-0 flex-1 pb-1">
            <div className="flex items-center gap-2.5">
              <button onClick={() => onOpenProfile(reel.user_id)} className="shrink-0 rounded-full ring-2 ring-white/20 transition hover:ring-white/60" aria-label={`Open ${reel.username}'s profile`}>
                <CreatorAvatar reel={reel} />
              </button>
              <button onClick={() => onOpenProfile(reel.user_id)} className="min-w-0 text-left">
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-sm font-semibold">{reel.author.displayName || reel.username}</span>
                  <VerifiedBadge verified={reel.author.isVerified} />
                </span>
                <span className="block truncate text-[11px] text-white/65">@{reel.username}</span>
              </button>
            </div>
            <button onClick={() => onOpenDetails(reel.id)} className="mt-2 block max-w-full text-left text-sm leading-relaxed text-white/85 hover:text-white">
              <span className="line-clamp-2">{reel.caption || 'Untitled SKOOLreal'}</span>
              <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-white/55">View post details</span>
            </button>
          </div>
          <div className="flex flex-col items-center gap-4">
            <button
              onClick={() => onLike(reel)}
              className={`flex flex-col items-center gap-1 rounded-full p-2 transition-colors ${liked ? 'text-[var(--color-accent-hover)]' : 'text-white'}`}
              aria-label={liked ? 'Unlike video' : 'Like video'}
            >
              <HeartIcon filled={liked} />
              <span className="text-[11px] font-semibold">{reel.likes.length}</span>
            </button>
            <button
              onClick={() => setCommentsOpen(value => !value)}
              className="flex flex-col items-center gap-1 rounded-full p-2 text-white transition-colors"
              aria-label="Show comments"
            >
              <CommentIcon />
              <span className="text-[11px] font-semibold">{reel.comments.length}</span>
            </button>
            <button
              onClick={shareReel}
              className="flex flex-col items-center gap-1 rounded-full p-2 text-white transition-colors"
              aria-label={copied ? 'Video link copied' : 'Share video'}
            >
              <ShareIcon />
              <span className="text-[11px] font-semibold">{copied ? 'Copied' : 'Share'}</span>
            </button>
          </div>
        </div>

        {commentsOpen && (
          <div className="absolute inset-x-0 bottom-0 z-10 flex max-h-[65%] flex-col rounded-t-2xl border-t border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
              <p className="text-sm font-semibold text-[var(--color-fg)]">Comments</p>
              <button
                onClick={() => setCommentsOpen(false)}
                className="text-xl leading-none text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]"
                aria-label="Close comments"
              >
                ×
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {reel.comments.length === 0 ? (
                <p className="py-5 text-center text-xs text-[var(--color-fg-muted)]">No comments yet.</p>
              ) : topLevelComments.map(item => (
                <div key={item.id} className="space-y-2">
                  {renderComment(item)}
                  {repliesFor(item.id).map(reply => renderComment(reply, true))}
                </div>
              ))}
            </div>
            <div className="border-t border-[var(--color-border)]">
              {replyingTo && (
                <div className="flex items-center gap-2 px-3 pt-2 text-[11px] text-[var(--color-fg-muted)]">
                  <span className="min-w-0 flex-1 truncate">Replying to @{replyingTo.username}</span>
                  <button type="button" onClick={() => setReplyingTo(null)} className="font-medium hover:text-[var(--color-fg)]">Cancel</button>
                </div>
              )}
              {commentError && <p className="px-3 pt-2 text-xs text-red-400">{commentError}</p>}
              <form onSubmit={submitComment} className="flex gap-2 p-3">
                <input
                  value={comment}
                  onChange={event => setComment(event.target.value)}
                  maxLength={500}
                  placeholder={replyingTo ? `Reply to @${replyingTo.username}` : 'Add a comment'}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-fg)] outline-none placeholder:text-[var(--color-fg-dim)] focus:border-[var(--color-accent)]"
                />
                <button
                  type="submit"
                  disabled={!comment.trim() || sending}
                  className="rounded-xl bg-[var(--color-accent)] px-3 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {replyingTo ? 'Reply' : 'Post'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

export default function SkoolReals({ profile, onOpenChannels, focusRealId, onFocusHandled }: Props) {
  const feedRef = useRef<HTMLDivElement>(null)
  const [reels, setReels] = useState<SkoolReal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [caption, setCaption] = useState('')
  const [posting, setPosting] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadStage, setUploadStage] = useState<'uploading' | 'processing' | null>(null)
  const [detailsRealId, setDetailsRealId] = useState<string | null>(null)
  const [profileUserId, setProfileUserId] = useState<string | null>(null)

  const loadReels = useCallback(async () => {
    try {
      const next = await api.getSkoolReals()
      setReels(next)
      setError('')
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Could not load SKOOLreals'
      setError(message.includes('skool_reals') || message.includes('schema cache')
        ? 'SKOOLreals needs its Supabase migration before posts can be shared.'
        : message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadReels()
    const channel = supabase.channel('skoolreals-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skool_reals' }, () => void loadReels())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skool_real_likes' }, () => void loadReels())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skool_real_comments' }, () => void loadReels())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skool_real_comment_likes' }, () => void loadReels())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => void loadReels())
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [loadReels])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => {
    const pendingIds = reels
      .filter(reel => reel.youtube_video_id && reel.processing_status === 'processing')
      .map(reel => reel.id)
    if (!pendingIds.length) return
    const refresh = async () => {
      await Promise.all(pendingIds.map(async realId => {
        try {
          const processingStatus = await api.refreshSkoolRealProcessingStatus(realId)
          setReels(current => current.map(reel =>
            reel.id === realId ? { ...reel, processing_status: processingStatus } : reel
          ))
        } catch {
          // Temporary YouTube status failures should not interrupt the feed.
        }
      }))
    }
    const timeout = window.setTimeout(() => void refresh(), 5000)
    const interval = window.setInterval(() => void refresh(), 15000)
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [reels.map(reel => `${reel.id}:${reel.processing_status}`).join('|')])

  useEffect(() => {
    if (loading || !focusRealId) return
    const frame = window.requestAnimationFrame(() => {
      const target = feedRef.current?.querySelector<HTMLElement>(`[data-real-id="${focusRealId}"]`)
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      onFocusHandled?.()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusRealId, loading, onFocusHandled, reels])

  const chooseFile = (selected: File | null) => {
    if (selected && selected.size > 512 * 1024 * 1024) {
      setFile(null)
      setPreviewUrl('')
      setError('Videos must be 512 MB or smaller.')
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setFile(selected)
    setPreviewUrl(selected ? URL.createObjectURL(selected) : '')
    setUploadProgress(0)
    setUploadStage(null)
    setError('')
  }

  const closeComposer = () => {
    if (posting) return
    chooseFile(null)
    setCaption('')
    setComposerOpen(false)
  }

  const createPost = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!file || posting) return
    setPosting(true)
    setError('')
    try {
      await api.createSkoolReal(file, caption, (percent, stage) => {
        setUploadProgress(percent)
        setUploadStage(stage)
      })
      await loadReels()
      chooseFile(null)
      setCaption('')
      setComposerOpen(false)
    } catch (postError) {
      setError(postError instanceof Error ? postError.message : 'Could not publish video')
    } finally {
      setPosting(false)
      setUploadStage(null)
    }
  }

  const toggleLike = async (reel: SkoolReal) => {
    const liked = reel.likes.includes(profile.userId)
    setReels(current => current.map(item => item.id === reel.id
      ? { ...item, likes: liked ? item.likes.filter(id => id !== profile.userId) : [...item.likes, profile.userId] }
      : item))
    try {
      await api.setSkoolRealLike(reel.id, !liked)
    } catch {
      await loadReels()
    }
  }

  const addComment = async (realId: string, content: string, parentCommentId?: string | null) => {
    await api.addSkoolRealComment(realId, content, profile.username, parentCommentId)
    await loadReels()
  }

  const toggleCommentLike = async (realId: string, comment: SkoolRealComment) => {
    const liked = comment.likes.includes(profile.userId)
    setReels(current => current.map(reel => reel.id === realId
      ? {
          ...reel,
          comments: reel.comments.map(item => item.id === comment.id
            ? { ...item, likes: liked ? item.likes.filter(id => id !== profile.userId) : [...item.likes, profile.userId] }
            : item),
        }
      : reel))
    try {
      await api.setSkoolRealCommentLike(comment.id, !liked)
    } catch {
      await loadReels()
    }
  }

  const deleteReal = async (reel: SkoolReal) => {
    await api.deleteSkoolReal(reel.id, reel.video_url, reel.youtube_video_id)
    setReels(current => current.filter(item => item.id !== reel.id))
    setDetailsRealId(null)
  }

  const recordView = useCallback(async (realId: string) => {
    try {
      const inserted = await api.recordSkoolRealView(realId)
      if (inserted) {
        setReels(current => current.map(item =>
          item.id === realId ? { ...item, views: item.views + 1 } : item
        ))
      }
    } catch {
      // View tracking must never interrupt playback.
    }
  }, [])

  const detailsReel = detailsRealId ? reels.find(reel => reel.id === detailsRealId) : undefined
  const creatorReels = profileUserId ? reels.filter(reel => reel.user_id === profileUserId) : []
  const creator = creatorReels[0]

  return (
    <section className="relative flex size-full min-w-0 flex-col overflow-hidden bg-[var(--color-bg)]">
      <header className="flex h-12 flex-shrink-0 items-center gap-3 border-b border-[var(--color-border)] px-2.5 sm:px-4">
        <button
          onClick={onOpenChannels}
          className="rounded-lg p-2 text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] lg:hidden"
          aria-label="Open channels"
        >
          <MenuIcon />
        </button>
        <div className="flex size-7 items-center justify-center rounded-lg bg-[var(--color-accent)] text-white">
          <VideoIcon />
        </div>
        <div>
          <h1 className="text-sm font-bold text-[var(--color-fg)]">SKOOLreals</h1>
          <p className="text-[10px] text-[var(--color-fg-muted)]">Videos from your school community</p>
        </div>
      </header>

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <div className="size-5 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)]" />
        </div>
      ) : reels.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-fg-muted)]">
            <VideoIcon />
          </div>
          <h2 className="text-lg font-semibold text-[var(--color-fg)]">No one has posted anything yet</h2>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-[var(--color-fg-muted)]">
            Make the first post by clicking the plus button at the bottom of the page.
          </p>
          {error && <p className="mt-4 max-w-sm text-xs text-red-400">{error}</p>}
        </div>
      ) : (
        <div ref={feedRef} className="min-h-0 flex-1 snap-y snap-mandatory overflow-y-auto">
          {reels.map(reel => (
            <ReelCard
              key={reel.id}
              reel={reel}
              profile={profile}
              onLike={toggleLike}
              onComment={addComment}
              onCommentLike={toggleCommentLike}
              onView={recordView}
              onOpenDetails={setDetailsRealId}
              onOpenProfile={setProfileUserId}
              paused={composerOpen || Boolean(detailsRealId) || Boolean(profileUserId)}
            />
          ))}
        </div>
      )}

      <button
        onClick={() => setComposerOpen(true)}
        className="absolute bottom-5 left-1/2 z-20 flex size-12 -translate-x-1/2 items-center justify-center rounded-full bg-[var(--color-accent)] text-white shadow-2xl transition-transform hover:scale-105"
        aria-label="Create a SKOOLreal"
      >
        <PlusIcon />
      </button>

      {composerOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm" onClick={closeComposer}>
          <form
            onSubmit={createPost}
            className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--color-fg)]">Create a SKOOLreal</h2>
                <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">Share a video up to 512 MB</p>
              </div>
              <button type="button" onClick={closeComposer} className="text-xl text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]" aria-label="Close">
                ×
              </button>
            </div>
            <div className="space-y-4 overflow-y-auto p-5">
              <label className="flex min-h-52 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-bg)] text-center hover:border-[var(--color-accent)]">
                {previewUrl ? (
                  <video src={previewUrl} className="max-h-80 w-full object-contain" controls playsInline />
                ) : (
                  <div className="p-8">
                    <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]">
                      <VideoIcon />
                    </div>
                    <p className="text-sm font-medium text-[var(--color-fg)]">Choose a video</p>
                    <p className="mt-1 text-xs text-[var(--color-fg-muted)]">MP4, WebM, MOV, or M4V</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/x-m4v"
                  className="hidden"
                  onChange={event => chooseFile(event.target.files?.[0] || null)}
                />
              </label>
              <div>
                <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">Caption</label>
                <textarea
                  value={caption}
                  onChange={event => setCaption(event.target.value)}
                  maxLength={220}
                  rows={3}
                  placeholder="Say something about your video"
                  className="w-full resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm text-[var(--color-fg)] outline-none placeholder:text-[var(--color-fg-dim)] focus:border-[var(--color-accent)]"
                />
                <p className="mt-1 text-right text-[10px] text-[var(--color-fg-dim)]">{caption.length}/220</p>
              </div>
              {posting && uploadStage && (
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-[var(--color-fg)]">
                      {uploadStage === 'uploading' ? 'Uploading to SKOOLreals…' : 'YouTube is processing…'}
                    </span>
                    <span className="tabular-nums text-[var(--color-fg-muted)]">
                      {uploadStage === 'uploading' ? `${uploadProgress}%` : 'Almost done'}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                    <div
                      className={`h-full rounded-full bg-[var(--color-accent)] transition-[width] ${
                        uploadStage === 'processing' ? 'animate-pulse' : ''
                      }`}
                      style={{ width: uploadStage === 'processing' ? '100%' : `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-[var(--color-fg-dim)]">
                    Keep this window open until publishing finishes.
                  </p>
                </div>
              )}
              {error && <p className="text-xs leading-relaxed text-red-400">{error}</p>}
            </div>
            <div className="border-t border-[var(--color-border)] p-4">
              <button
                type="submit"
                disabled={!file || posting}
                className="w-full rounded-xl bg-[var(--color-accent)] py-3 text-sm font-semibold text-white disabled:opacity-40"
              >
                {posting
                  ? uploadStage === 'uploading'
                    ? `Uploading ${uploadProgress}%`
                    : 'Finishing upload…'
                  : 'Publish SKOOLreal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {detailsReel && (
        <PostDetailsModal
          reel={detailsReel}
          canDelete={detailsReel.user_id === profile.userId}
          onDelete={() => deleteReal(detailsReel)}
          onClose={() => setDetailsRealId(null)}
        />
      )}

      {creator && (
        <CreatorProfileModal
          creator={creator}
          reels={creatorReels}
          onView={recordView}
          onClose={() => setProfileUserId(null)}
        />
      )}
    </section>
  )
}
