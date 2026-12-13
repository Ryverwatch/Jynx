import { startTransition, useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { api, type AppNotification, type ChatServer, type GroupConversationSummary, type MessageReaction, type UserTimeout } from '../lib/api'
import { type UISettings, DEFAULT_SETTINGS, loadSettings, saveSettings, applySettings } from '../lib/settings'
import { getSkoolAIResponse, containsSkoolAIMention, type AIProvider, type AIReplyContext } from '../lib/bot'
import VoiceChannel from './VoiceChannel'
import AvatarEditor from './AvatarEditor'
import UserSettings from './UserSettings'
import ReportModal from './ReportModal'
import UserProfileCard, { type PublicProfile } from './UserProfileCard'
import SkoolReals from './SkoolReals'
import SkoolAIRooms from './SkoolAIRooms'
import VerifiedBadge from './VerifiedBadge'
import { ChannelSettings } from './RoleManager'
import ServerRail, { AccountServerTagPicker } from './ServerRail'
import DiscordServerSettings from './DiscordServerSettings'
import ServerInviteDialog from './ServerInviteDialog'
import ServerTagBadge from './ServerTagBadge'
import { BellIcon, DirectMessagePanel, DirectMessagesSidebar, GroupDirectMessagePanel, NotificationsPanel } from './DirectMessaging'
import type { Profile } from '../App'
import { EMOJI_CHOICES } from '../lib/emojis'

interface Message {
  id: string
  channel_id: string
  user_id: string
  username: string
  content: string
  created_at: string
  edited_at?: string | null
}

interface Channel {
  id: string
  name: string
  description: string
  type: 'text' | 'voice' | 'category'
  read_only: boolean
  position: number
  category_id?: string | null
  icon?: string | null
}

const SKOOL_AI_USERNAME = 'SKOOL AI'
const SKOOL_AI_USER_ID = 'ai-skool'
const HIDDEN_MEMBER_USERNAMES = new Set(['ryverwatch', 'life'])
const ALWAYS_VISIBLE_PINGABLE_USER_IDS = new Set(['b1099c71-1c09-4198-bd7f-fe7a301c225a'])
const SLASH_COMMANDS = [
  { name: 'report', usage: '/report username reason', description: 'Privately report a member to the owners', ownerOnly: false, adminAllowed: false },
  { name: 'suggestion', usage: '/suggestion your idea', description: 'Submit an idea for owner review', ownerOnly: false, adminAllowed: false },
  { name: 'timeout', usage: '/timeout username 5m', description: 'Temporarily stop a member from messaging', ownerOnly: true, adminAllowed: true },
  { name: 'untimeout', usage: '/untimeout username', description: 'Remove a member timeout', ownerOnly: true, adminAllowed: true },
  { name: 'ban', usage: '/ban username optional reason', description: 'Immediately ban a member', ownerOnly: true, adminAllowed: false },
  { name: 'unban', usage: '/unban username', description: 'Remove a member ban', ownerOnly: true, adminAllowed: false },
  { name: 'verify', usage: '/verify username', description: 'Add a verified checkmark', ownerOnly: true, adminAllowed: true },
  { name: 'unverify', usage: '/unverify username', description: 'Remove a verified checkmark', ownerOnly: true, adminAllowed: true },
  { name: 'grant', usage: '/grant username', description: 'Give a member admin powers', ownerOnly: true, adminAllowed: false },
  { name: 'ungrant', usage: '/ungrant username', description: 'Remove a member’s admin powers', ownerOnly: true, adminAllowed: false },
] as const

function isAlwaysVisiblePingable(userId: string) {
  return ALWAYS_VISIBLE_PINGABLE_USER_IDS.has(userId)
}

function isHiddenMember(userId: string, username: string) {
  return !isAlwaysVisiblePingable(userId) && HIDDEN_MEMBER_USERNAMES.has(username.toLowerCase())
}

function canPingMember(profile: Pick<PublicProfile, 'userId' | 'username' | 'isBanned' | 'canBePinged'>) {
  return !profile.isBanned && (
    isAlwaysVisiblePingable(profile.userId)
    || (profile.canBePinged !== false && !isHiddenMember(profile.userId, profile.username))
  )
}

function isStaffCategoryName(name: string) {
  const normalized = name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return normalized === 'admins and owners' || normalized === 'admin and owners'
}

function filterAccessibleChannels(channels: Channel[], isStaff: boolean) {
  if (isStaff) return channels
  const restrictedCategoryIds = new Set(
    channels
      .filter(channel => channel.type === 'category' && isStaffCategoryName(channel.name))
      .map(channel => channel.id)
  )
  return channels.filter(channel =>
    !restrictedCategoryIds.has(channel.id)
    && !restrictedCategoryIds.has(channel.category_id || '')
  )
}

function normalizeMessage(message: Message): Message {
  return message.username === SKOOL_AI_USERNAME
    ? { ...message, user_id: SKOOL_AI_USER_ID }
    : message
}

function isSkoolAIChannel(channel: Channel | null): boolean {
  if (channel?.type !== 'text') return false
  const name = channel.name.toLowerCase()
  const compactName = name.replace(/[^a-z0-9]/g, '')
  return compactName === 'skoolai' || compactName === 'ai' || /(^|[-_\s])ai($|[-_\s])/.test(name)
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
function formatDate(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today at ' + formatTime(iso)
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday at ' + formatTime(iso)
  return d.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
}
function parseTimeoutDuration(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d+)(s|m|h|d)$/)
  if (!match) return null
  const amount = Number(match[1])
  const multiplier = match[2] === 'd' ? 86400 : match[2] === 'h' ? 3600 : match[2] === 'm' ? 60 : 1
  const seconds = amount * multiplier
  return seconds >= 10 && seconds <= 2419200 ? seconds : null
}
function isSameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString()
}
function avatarHue(name: string) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  return h
}
function initials(name: string) { return name.slice(0, 2).toUpperCase() }

const URL_RE = /(https?:\/\/[^\s<>"']+)/g

// ─── Link embed ──────────────────────────────────────────────────────────────

const embedCache = new Map<string, { title?: string; description?: string; image?: string; domain?: string } | null>()

function LinkEmbed({ url }: { url: string }) {
  const [meta, setMeta] = useState<{ title?: string; description?: string; image?: string; domain?: string } | null | undefined>(undefined)

  useEffect(() => {
    if (embedCache.has(url)) { setMeta(embedCache.get(url)); return }
    fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`)
      .then(r => r.json())
      .then(data => {
        if (data.status !== 'success') throw new Error('no data')
        const m = {
          title: data.data?.title ?? undefined,
          description: data.data?.description ?? undefined,
          image: data.data?.image?.url ?? undefined,
          domain: data.data?.publisher ?? (() => { try { return new URL(url).hostname.replace('www.', '') } catch { return url } })(),
        }
        embedCache.set(url, m)
        setMeta(m)
      })
      .catch(() => { embedCache.set(url, null); setMeta(null) })
  }, [url])

  if (meta === undefined) return null // loading
  if (!meta || (!meta.title && !meta.description && !meta.image)) return null

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block mt-2 rounded-lg overflow-hidden max-w-sm hover:opacity-95 transition-opacity"
      style={{ borderLeft: '3px solid var(--color-accent)', backgroundColor: 'var(--color-surface-2)', textDecoration: 'none' }}
      onClick={e => e.stopPropagation()}
    >
      <div className="flex gap-3 p-3">
        <div className="flex-1 min-w-0 space-y-0.5">
          {meta.domain && <p className="text-[10px] font-medium uppercase tracking-wide truncate" style={{ color: 'var(--color-accent)' }}>{meta.domain}</p>}
          {meta.title && <p className="text-xs font-semibold truncate" style={{ color: 'var(--color-fg)' }}>{meta.title}</p>}
          {meta.description && <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--color-fg-muted)' }}>{meta.description}</p>}
        </div>
        {meta.image && (
          <img src={meta.image} alt="" loading="lazy" decoding="async" className="w-16 h-16 object-cover rounded flex-shrink-0" onError={e => (e.currentTarget.style.display = 'none')} />
        )}
      </div>
    </a>
  )
}

type MediaEmbed =
  | { type: 'iframe'; src: string; title: string; layout: 'video' | 'portrait' | 'post' }
  | { type: 'video' | 'audio' | 'image'; src: string }

type TikTokResolution = { canonicalUrl?: string; videoUrl?: string } | null
const tiktokResolutionCache = new Map<string, TikTokResolution>()

function isTikTokUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'tiktok.com' || host.endsWith('.tiktok.com')
  } catch {
    return false
  }
}

function getMediaEmbed(url: string): MediaEmbed | null {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    const pathParts = parsed.pathname.split('/').filter(Boolean)

    if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const id = host === 'youtu.be'
        ? pathParts[0]
        : parsed.searchParams.get('v') || (['shorts', 'embed', 'live'].includes(pathParts[0]) ? pathParts[1] : null)
      if (id && /^[\w-]{6,}$/.test(id)) {
        return { type: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}`, title: 'YouTube video player', layout: 'video' }
      }
    }

    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const id = pathParts.find(part => /^\d+$/.test(part))
      if (id) return { type: 'iframe', src: `https://player.vimeo.com/video/${id}`, title: 'Vimeo video player', layout: 'video' }
    }

    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      const videoIndex = pathParts.indexOf('video')
      const id = videoIndex >= 0 ? pathParts[videoIndex + 1] : null
      if (id && /^\d+$/.test(id)) {
        return {
          type: 'iframe',
          src: `https://www.tiktok.com/embed/v2/${id}`,
          title: 'TikTok video player',
          layout: 'portrait',
        }
      }
    }

    if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
      const kind = pathParts[0] === 'reels' ? 'reel' : pathParts[0]
      const id = pathParts[1]
      if (['p', 'reel', 'tv'].includes(kind) && id && /^[\w-]+$/.test(id)) {
        return {
          type: 'iframe',
          src: `https://www.instagram.com/${kind}/${id}/embed/`,
          title: 'Instagram post',
          layout: 'portrait',
        }
      }
    }

    if ((host === 'snapchat.com' || host.endsWith('.snapchat.com')) && pathParts[0] === 'spotlight' && pathParts[1]) {
      return {
        type: 'iframe',
        src: `https://www.snapchat.com/spotlight/${encodeURIComponent(pathParts[1])}/embed`,
        title: 'Snapchat Spotlight video',
        layout: 'portrait',
      }
    }

    if (host === 'fb.watch' || host === 'facebook.com' || host.endsWith('.facebook.com')) {
      const isVideo = host === 'fb.watch'
        || pathParts.includes('videos')
        || pathParts.includes('reel')
        || parsed.pathname === '/watch'
        || parsed.searchParams.has('v')
      if (isVideo) {
        return {
          type: 'iframe',
          src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false`,
          title: 'Facebook video player',
          layout: 'video',
        }
      }
    }

    if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com')) {
      const statusIndex = pathParts.indexOf('status')
      const id = statusIndex >= 0 ? pathParts[statusIndex + 1] : null
      if (id && /^\d+$/.test(id)) {
        return {
          type: 'iframe',
          src: `https://platform.twitter.com/embed/Tweet.html?id=${id}&theme=dark`,
          title: 'X post',
          layout: 'post',
        }
      }
    }

    if (host === 'dai.ly' || host === 'dailymotion.com' || host.endsWith('.dailymotion.com')) {
      const videoIndex = pathParts.indexOf('video')
      const id = host === 'dai.ly' ? pathParts[0] : videoIndex >= 0 ? pathParts[videoIndex + 1] : null
      if (id && /^[\w-]+$/.test(id)) {
        return { type: 'iframe', src: `https://www.dailymotion.com/embed/video/${id}`, title: 'Dailymotion video player', layout: 'video' }
      }
    }

    if (host === 'streamable.com' && pathParts[0] && /^[\w-]+$/.test(pathParts[0])) {
      return { type: 'iframe', src: `https://streamable.com/e/${pathParts[0]}`, title: 'Streamable video player', layout: 'video' }
    }

    if ((host === 'loom.com' || host.endsWith('.loom.com')) && ['share', 'embed'].includes(pathParts[0]) && pathParts[1]) {
      return { type: 'iframe', src: `https://www.loom.com/embed/${encodeURIComponent(pathParts[1])}`, title: 'Loom video player', layout: 'video' }
    }

    if (host === 'clips.twitch.tv' && pathParts[0]) {
      return {
        type: 'iframe',
        src: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(pathParts[0])}&parent=${encodeURIComponent(window.location.hostname)}`,
        title: 'Twitch clip player',
        layout: 'video',
      }
    }

    if ((host === 'twitch.tv' || host.endsWith('.twitch.tv')) && pathParts[0] === 'videos' && pathParts[1]) {
      return {
        type: 'iframe',
        src: `https://player.twitch.tv/?video=${encodeURIComponent(pathParts[1])}&parent=${encodeURIComponent(window.location.hostname)}`,
        title: 'Twitch video player',
        layout: 'video',
      }
    }

    const path = parsed.pathname.toLowerCase()
    if (/\.(mp4|webm|ogv|mov|m4v)$/.test(path)) return { type: 'video', src: url }
    if (/\.(mp3|wav|ogg|m4a|aac|flac)$/.test(path)) return { type: 'audio', src: url }
    if (/\.(png|jpe?g|gif|webp|avif)$/.test(path)) return { type: 'image', src: url }
  } catch {
    return null
  }
  return null
}

function MessageEmbed({ url }: { url: string }) {
  const needsTikTokResolution = isTikTokUrl(url) && !getMediaEmbed(url)
  const [tiktokResolution, setTikTokResolution] = useState<TikTokResolution | undefined>(() =>
    needsTikTokResolution ? tiktokResolutionCache.get(url) : null
  )

  useEffect(() => {
    if (!needsTikTokResolution) {
      setTikTokResolution(null)
      return
    }
    if (tiktokResolutionCache.has(url)) {
      setTikTokResolution(tiktokResolutionCache.get(url))
      return
    }

    let active = true
    fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}&video=true`)
      .then(response => response.json())
      .then(data => {
        if (data.status !== 'success') throw new Error('Unable to resolve TikTok link')
        const canonicalUrl = typeof data.data?.url === 'string' ? data.data.url : undefined
        const videoUrl = typeof data.data?.video?.url === 'string' ? data.data.video.url : undefined
        const resolution = canonicalUrl || videoUrl ? { canonicalUrl, videoUrl } : null
        tiktokResolutionCache.set(url, resolution)
        if (active) setTikTokResolution(resolution)
      })
      .catch(() => {
        tiktokResolutionCache.set(url, null)
        if (active) setTikTokResolution(null)
      })

    return () => { active = false }
  }, [needsTikTokResolution, url])

  const resolvedMedia = tiktokResolution?.canonicalUrl ? getMediaEmbed(tiktokResolution.canonicalUrl) : null
  const media = resolvedMedia
    || (tiktokResolution?.videoUrl ? { type: 'video' as const, src: tiktokResolution.videoUrl } : null)
    || getMediaEmbed(url)

  if (needsTikTokResolution && tiktokResolution === undefined) {
    return (
      <div className="mt-2 w-full max-w-sm aspect-[9/16] max-h-[70vh] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] flex items-center justify-center">
        <p className="text-xs text-[var(--color-fg-muted)]">Loading TikTok video…</p>
      </div>
    )
  }

  if (!media) return <LinkEmbed url={url} />

  if (media.type === 'iframe') {
    const layoutClass = media.layout === 'portrait'
      ? 'max-w-sm aspect-[9/16] max-h-[70vh]'
      : media.layout === 'post'
        ? 'max-w-xl min-h-96'
        : 'max-w-xl aspect-video'
    return (
      <div className={`mt-2 w-full ${layoutClass} overflow-hidden rounded-xl border border-[var(--color-border)] bg-black`}>
        <iframe
          src={media.src}
          title={media.title}
          className="size-full"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    )
  }

  if (media.type === 'video') {
    return (
      <video
        src={media.src}
        className="mt-2 w-full max-w-xl max-h-96 rounded-xl border border-[var(--color-border)] bg-black"
        controls
        playsInline
        preload="none"
        onClick={e => e.stopPropagation()}
      >
        Your browser does not support embedded video.
      </video>
    )
  }

  if (media.type === 'audio') {
    return (
      <div className="mt-2 w-full max-w-xl rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
        <p className="mb-2 text-xs font-medium text-[var(--color-fg-muted)]">Audio attachment</p>
        <audio src={media.src} className="w-full" controls preload="none" onClick={e => e.stopPropagation()}>
          Your browser does not support embedded audio.
        </audio>
      </div>
    )
  }

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 block w-fit max-w-xl" onClick={e => e.stopPropagation()}>
      <img
        src={media.src}
        alt="Linked media"
        loading="lazy"
        decoding="async"
        className="max-h-96 max-w-full rounded-xl border border-[var(--color-border)] object-contain hover:opacity-90 transition-opacity"
      />
    </a>
  )
}

function extractFirstUrl(content: string): string | null {
  const cleaned = content.replace(/\[reply:[^\]]+\]\n?/, '').replace(/\[attachment:[^\]]+\]/g, '')
  const match = cleaned.match(URL_RE)
  return match?.[0] ?? null
}

function isMentioned(content: string, username: string, validUsernames: Set<string>, senderIsAdmin?: boolean): boolean {
  const matches = content.match(/@[\w!]+/g)
  if (!matches) return false
  return matches.some(m => {
    const name = m.slice(1).toLowerCase()
    if (name === 'everyone') return !!senderIsAdmin
    return name === username.toLowerCase() && validUsernames.has(name)
  })
}

type ReplyPreviewInfo = {
  text: string
  media: { type: 'image' | 'video'; url: string | null } | null
}

function getReplyAttachment(content: string) {
  const match = content.match(/\[attachment:([^\]]+)\]/)
  if (!match) return null
  return {
    type: /\.(mp4|webm|mov)(?:[?#]|$)/i.test(match[1]) ? 'video' as const : 'image' as const,
    url: match[1],
  }
}

function replyText(content: string) {
  return content
    .replace(/\[reply:[^\]]+\]\n?/g, '')
    .replace(/\[attachment:[^\]]+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function serializeReplyPreview(content: string) {
  const attachment = getReplyAttachment(content)
  const text = replyText(content).slice(0, 80)
  if (!attachment) return text
  return `media:${attachment.type}:${encodeURIComponent(attachment.url)}:${encodeURIComponent(text)}`
}

function parseReplyPreview(preview: string): ReplyPreviewInfo {
  const mediaToken = preview.match(/^media:(image|video):([^:]*)(?::(.*))?$/)
  if (mediaToken) {
    try {
      return {
        text: decodeURIComponent(mediaToken[3] || '') || `${mediaToken[1] === 'video' ? 'Video' : 'Image'} attachment`,
        media: {
          type: mediaToken[1] as 'image' | 'video',
          url: decodeURIComponent(mediaToken[2]),
        },
      }
    } catch {
      return {
        text: `${mediaToken[1] === 'video' ? 'Video' : 'Image'} attachment`,
        media: { type: mediaToken[1] as 'image' | 'video', url: null },
      }
    }
  }

  // Preserve a clean presentation for replies created before media reply tokens existed.
  const legacyAttachment = preview.match(/\[attachment:([^\]]*)\]?/)
  if (legacyAttachment || preview.startsWith('[attachment:')) {
    const url = legacyAttachment?.[1] || null
    return {
      text: url && /\.(mp4|webm|mov)(?:[?#]|$)/i.test(url) ? 'Video attachment' : 'Image attachment',
      media: {
        type: url && /\.(mp4|webm|mov)(?:[?#]|$)/i.test(url) ? 'video' : 'image',
        url,
      },
    }
  }

  return { text: preview, media: null }
}

function renderTextWithLinks(
  text: string,
  keyPrefix: string,
  currentUsername?: string,
  validUsernames?: Set<string>,
  senderIsAdmin?: boolean,
  channelMap?: Map<string, string>, // name → id
  onNavigateChannel?: (id: string) => void,
  profileMap?: Map<string, PublicProfile>,
  onOpenProfile?: (userId: string, username: string) => void,
): React.ReactNode[] {
  const parts = text.split(/(https?:\/\/[^\s<>"']+|@[\w!]+|#[\w-]+)/g)
  return parts.map((part, i) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={`${keyPrefix}-l-${i}`}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-dotted hover:decoration-solid transition-all"
          style={{ color: 'var(--color-accent)' }}
          onClick={(e) => e.stopPropagation()}
        >
          {part}
        </a>
      )
    }
    if (/^#[\w-]+$/.test(part)) {
      const chName = part.slice(1).toLowerCase()
      const chId = channelMap?.get(chName)
      if (!chId) return <span key={`${keyPrefix}-t-${i}`}>{part}</span>
      return (
        <span
          key={`${keyPrefix}-ch-${i}`}
          className="rounded px-1 py-0.5 font-semibold cursor-pointer hover:opacity-80 transition-opacity"
          style={{ backgroundColor: 'rgba(99,102,241,0.15)', color: '#818cf8' }}
          onClick={(e) => { e.stopPropagation(); onNavigateChannel?.(chId) }}
        >
          {part}
        </span>
      )
    }
    if (/^@[\w!]+$/.test(part)) {
      const mentionedName = part.slice(1).toLowerCase()
      const isEveryone = mentionedName === 'everyone'
      // @everyone only activates if the sender is an admin/owner
      if (isEveryone && !senderIsAdmin) return <span key={`${keyPrefix}-t-${i}`}>{part}</span>
      const isSkoolAI = mentionedName === 'skoolai'
      const isValidUser = isEveryone || isSkoolAI || (validUsernames ? validUsernames.has(mentionedName) : false)
      if (!isValidUser) return <span key={`${keyPrefix}-t-${i}`}>{part}</span>
      const isSelf = !isEveryone && !isSkoolAI && currentUsername && mentionedName === currentUsername.toLowerCase()
      const mentionedProfile = profileMap?.get(mentionedName)
      const displayLabel = isEveryone
        ? '@everyone'
        : isSkoolAI
          ? 'SKOOL AI'
          : mentionedProfile?.displayName || mentionedProfile?.username || mentionedName
      const canOpenProfile = isSkoolAI || !!mentionedProfile
      return (
        <button
          type="button"
          key={`${keyPrefix}-m-${i}`}
          className={`mx-0.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline font-semibold transition-colors ${
            canOpenProfile ? 'cursor-pointer hover:brightness-125' : 'cursor-default'
          }`}
          style={{
            backgroundColor: isEveryone ? 'rgba(249,115,22,0.2)' : isSkoolAI ? 'rgba(168,85,247,0.2)' : isSelf ? 'rgba(250,204,21,0.18)' : 'rgba(99,102,241,0.18)',
            color: isEveryone ? '#fb923c' : isSkoolAI ? '#c084fc' : isSelf ? '#facc15' : '#818cf8',
            borderColor: isEveryone ? 'rgba(249,115,22,0.3)' : isSkoolAI ? 'rgba(168,85,247,0.3)' : isSelf ? 'rgba(250,204,21,0.28)' : 'rgba(99,102,241,0.28)',
          }}
          onClick={(event) => {
            event.stopPropagation()
            if (isSkoolAI) onOpenProfile?.(SKOOL_AI_USER_ID, SKOOL_AI_USERNAME)
            else if (mentionedProfile) onOpenProfile?.(mentionedProfile.userId, mentionedProfile.username)
          }}
        >
          <span>{displayLabel}</span>
          {mentionedProfile && <VerifiedBadge verified={mentionedProfile.isVerified} className="size-3.5" />}
        </button>
      )
    }
    return <span key={`${keyPrefix}-t-${i}`}>{part}</span>
  })
}

function renderContent(
  text: string,
  currentUsername?: string,
  validUsernames?: Set<string>,
  senderIsAdmin?: boolean,
  channelMap?: Map<string, string>,
  onNavigateChannel?: (id: string) => void,
  profileMap?: Map<string, PublicProfile>,
  onOpenProfile?: (userId: string, username: string) => void,
  onNavigateReply?: (messageId: string) => void,
): React.ReactNode[] {
  let lines = text.split('\n')
  const nodes: React.ReactNode[] = []

  // Strip reply prefix from first line and render as quote block
  if (lines[0]?.startsWith('[reply:') && lines[0].endsWith(']')) {
    const inner = lines[0].slice(7, -1)
    const firstColon = inner.indexOf(':')
    const secondColon = inner.indexOf(':', firstColon + 1)
    const replyMessageId = inner.slice(0, firstColon)
    const replyUsername = inner.slice(firstColon + 1, secondColon)
    const replyPreview = inner.slice(secondColon + 1)
    const previewInfo = parseReplyPreview(replyPreview)
    nodes.push(
      <span
        key="reply-block"
        className="mb-1.5 flex max-w-sm cursor-pointer items-center gap-2 opacity-85 transition-opacity hover:opacity-100"
        style={{ display: 'flex' }}
        role="button"
        tabIndex={0}
        title="Go to replied message"
        onClick={(event) => {
          event.stopPropagation()
          onNavigateReply?.(replyMessageId)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          event.stopPropagation()
          onNavigateReply?.(replyMessageId)
        }}
      >
        <span className="shrink-0" style={{ color: 'var(--color-accent)', fontSize: 14, lineHeight: 1 }}>↩</span>
        <span
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-xs"
          style={{ backgroundColor: 'var(--color-surface-2)', color: 'var(--color-fg-muted)', borderLeft: '2px solid var(--color-accent)', display: 'flex' }}
        >
          {previewInfo.media && (
            previewInfo.media.url ? (
              previewInfo.media.type === 'video' ? (
                <video src={previewInfo.media.url} className="size-8 shrink-0 rounded-md bg-black object-cover" muted playsInline preload="metadata" />
              ) : (
                <img src={previewInfo.media.url} alt="" loading="lazy" decoding="async" className="size-8 shrink-0 rounded-md bg-black object-cover" />
              )
            ) : (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--color-surface-3)] text-[var(--color-fg-muted)]">
                <ImageIcon size={15} />
              </span>
            )
          )}
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold" style={{ color: 'var(--color-fg)' }}>{replyUsername}</span>
            {previewInfo.text ? `: ${previewInfo.text}` : ''}
          </span>
        </span>
      </span>
    )
    lines = lines.slice(1)
  }

  lines.forEach((line, li) => {
    if (li > 0) nodes.push(<br key={`br-${li}`} />)

    if (line.startsWith('[attachment:') && line.endsWith(']')) {
      const url = line.slice('[attachment:'.length, -1)
      const isVideo = /\.(mp4|webm|mov)(?:[?#]|$)/i.test(url)
      nodes.push(
        isVideo
          ? <video
              key={`video-${li}`}
              src={url}
              className="mt-2 max-h-96 w-full max-w-xl rounded-xl border border-border bg-black"
              controls
              playsInline
              preload="none"
              onClick={event => event.stopPropagation()}
            />
          : <img
              key={`img-${li}`}
              src={url}
              alt="attachment"
              loading="lazy"
              decoding="async"
              className="max-w-sm max-h-80 rounded-xl mt-2 block cursor-pointer hover:opacity-90 transition-opacity"
              onClick={() => window.open(url, '_blank')}
            />
      )
      return
    }

    // Bold and italic parsing, then link/mention detection within plain segments
    const parts = line.split(/(\*\*[\s\S]+?\*\*|\*[^\s][\s\S]*?[^\s]\*|\*[^\s]\*)/g)
    parts.forEach((part, i) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4)
        nodes.push(<strong key={`${li}-${i}`}>{renderTextWithLinks(part.slice(2, -2), `${li}-${i}`, currentUsername, validUsernames, senderIsAdmin, channelMap, onNavigateChannel, profileMap, onOpenProfile)}</strong>)
      else if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
        nodes.push(<em key={`${li}-${i}`}>{renderTextWithLinks(part.slice(1, -1), `${li}-${i}`, currentUsername, validUsernames, senderIsAdmin, channelMap, onNavigateChannel, profileMap, onOpenProfile)}</em>)
      else
        nodes.push(...renderTextWithLinks(part, `${li}-${i}`, currentUsername, validUsernames, senderIsAdmin, channelMap, onNavigateChannel, profileMap, onOpenProfile))
    })
  })
  return nodes
}

// ─── Icons ──────────────────────────────────────────────────────────────────

function HashIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M9 3L6 21M18 3l-3 18M3 9h18M3 15h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  )
}
function SpeakerIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
    </svg>
  )
}
function LockIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
  )
}
function UnlockIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>
    </svg>
  )
}
function TrashIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
    </svg>
  )
}
function ReplyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>
    </svg>
  )
}
function EditIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
    </svg>
  )
}
function FolderIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    </svg>
  )
}
function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M2 21l21-9L2 3v7l15 2-15 2v7z"/>
    </svg>
  )
}
function MuteIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2H3v2a9 9 0 0 0 8 8.94V23h2v-2.06A9 9 0 0 0 21 12v-2h-2z"/>
    </svg>
  )
}
function SettingsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
    </svg>
  )
}
function DragHandle() {
  return (
    <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" className="opacity-30 cursor-grab active:cursor-grabbing flex-shrink-0">
      <circle cx="2" cy="2" r="1.2"/><circle cx="6" cy="2" r="1.2"/>
      <circle cx="2" cy="6" r="1.2"/><circle cx="6" cy="6" r="1.2"/>
      <circle cx="2" cy="10" r="1.2"/><circle cx="6" cy="10" r="1.2"/>
    </svg>
  )
}
function ChevronDown({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <polyline points="6 9 12 15 18 9"/>
    </svg>
  )
}
function ImageIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>
      <polyline points="21 15 16 10 5 21"/>
    </svg>
  )
}
function PlusIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
  )
}

type ServerMenuGlyphKind = 'invite' | 'settings' | 'roles' | 'channel' | 'category' | 'discover' | 'bell' | 'tag' | 'info' | 'external' | 'leave'

function ServerMenuGlyph({ kind }: { kind: ServerMenuGlyphKind }) {
  const paths: Record<ServerMenuGlyphKind, React.ReactNode> = {
    invite: <><circle cx="9" cy="8" r="3"/><path d="M4 19v-1a5 5 0 0 1 10 0v1M17 8v6M14 11h6"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.8 1.8 0 0 0 .36 2l.06.06-2.12 2.12-.06-.06a1.8 1.8 0 0 0-2-.36 1.8 1.8 0 0 0-1.1 1.65V20.5h-3v-.09a1.8 1.8 0 0 0-1.1-1.65 1.8 1.8 0 0 0-2 .36l-.06.06-2.12-2.12.06-.06a1.8 1.8 0 0 0 .36-2 1.8 1.8 0 0 0-1.65-1.1H5v-3h.09a1.8 1.8 0 0 0 1.65-1.1 1.8 1.8 0 0 0-.36-2l-.06-.06 2.12-2.12.06.06a1.8 1.8 0 0 0 2 .36 1.8 1.8 0 0 0 1.1-1.65V4.3h3v.09a1.8 1.8 0 0 0 1.1 1.65 1.8 1.8 0 0 0 2-.36l.06-.06 2.12 2.12-.06.06a1.8 1.8 0 0 0-.36 2 1.8 1.8 0 0 0 1.65 1.1h.09v3h-.09A1.8 1.8 0 0 0 19.4 15Z"/></>,
    roles: <><circle cx="9" cy="8" r="3"/><path d="M4 19v-1a5 5 0 0 1 10 0v1M16 6h4M18 4v4M16 13h4M18 11v4"/></>,
    channel: <><path d="M10 3 7 21M17 3l-3 18M4 9h16M3 15h16"/></>,
    category: <><path d="M3 7h7l2 2h9v10H3Z"/><path d="M8 12v4M6 14h4"/></>,
    discover: <><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
    tag: <><path d="M20 13 13 20l-9-9V4h7l9 9Z"/><circle cx="8.5" cy="8.5" r="1"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    external: <><path d="M14 4h6v6M20 4 10 14"/><path d="M20 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4"/></>,
    leave: <><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/></>,
  }
  return <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>
}

function ServerMenuButton({ icon, label, onClick, danger = false }: {
  icon: ServerMenuGlyphKind
  label: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm font-medium transition-colors ${
        danger
          ? 'text-red-400 hover:bg-red-500 hover:text-white'
          : 'text-fg hover:bg-accent hover:text-white'
      }`}
    >
      <ServerMenuGlyph kind={icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )
}
function AddReactionIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/>
      <path d="M8 14s1.2 1.5 3 1.5 3-1.5 3-1.5M8.5 9h.01M13.5 9h.01M19 16v6M16 19h6"/>
    </svg>
  )
}
function UsersIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
      <circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
      <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  )
}

// ─── Avatar ──────────────────────────────────────────────────────────────────
function Avatar({ userId, username, avColor, avEmoji, avUrl, size = 40 }: {
  userId: string; username: string; avColor?: string; avEmoji?: string; avUrl?: string; size?: number
}) {
  // Bot avatar
  if (username === 'SKOOL AI') {
    return (
      <div
        className="rounded-full flex items-center justify-center flex-shrink-0"
        style={{ width: size, height: size, background: 'linear-gradient(135deg, #6C5CE7, #a855f7)', fontSize: size * 0.5 }}
      >
        🤖
      </div>
    )
  }
  if (avUrl) {
    return (
      <img
        src={avUrl}
        alt={username}
        loading="lazy"
        decoding="async"
        className="rounded-full object-cover flex-shrink-0"
        style={{ width: size, height: size }}
      />
    )
  }
  const bg = avColor || `hsl(${avatarHue(username)}, 50%, 38%)`
  const content = avEmoji || initials(username)
  const fontSize = size <= 28 ? 10 : size <= 36 ? 12 : 16
  return (
    <div
      className="rounded-full flex items-center justify-center font-semibold flex-shrink-0 select-none"
      style={{ width: size, height: size, backgroundColor: bg, color: '#fff', fontSize }}
    >
      {content}
    </div>
  )
}

// Emoji picker for channel icons
const CHANNEL_ICONS = ['💬','📢','🎮','🎵','🏆','📚','🔥','⚡','🌟','🎯','👑','🚀','💡','❓','📣','🎉','🌈','🔔','🛡','⚽']

// ─── Main Component ───────────────────────────────────────────────────────────
export default function ChatApp({ profile, initialMode = 'chat' }: { profile: Profile; initialMode?: 'chat' | 'ai' }) {
  const sharedRealId = new URLSearchParams(window.location.search).get('real')
  const pingAudio = useRef<HTMLAudioElement | null>(null)
  const aiRespondingRef = useRef(false)
  const pendingTouchTapRef = useRef<{
    key: string
    timer: ReturnType<typeof setTimeout>
    runSingle: () => void
  } | null>(null)
  const lastTouchRef = useRef<{ key: string; time: number } | null>(null)
  const touchMenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchMenuGuardUntilRef = useRef(0)
  useEffect(() => {
    const a = new Audio(new URL('../imports/recording000000.mp4', import.meta.url).href)
    a.volume = 0.7
    pingAudio.current = a
  }, [])

  useEffect(() => () => {
    if (pendingTouchTapRef.current) clearTimeout(pendingTouchTapRef.current.timer)
    if (touchMenuTimerRef.current) clearTimeout(touchMenuTimerRef.current)
  }, [])

  const [channels, setChannels] = useState<Channel[]>([])
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null)
  const [activeVoiceChannel, setActiveVoiceChannel] = useState<{
    channelId: string
    channelName: string
    serverId: string
    serverName: string
  } | null>(null)
  const [voiceMuted, setVoiceMuted] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [messageReactions, setMessageReactions] = useState<Record<string, MessageReaction[]>>({})
  const [input, setInputState] = useState('')
  const [sending, setSending] = useState(false)
  const [addingType, setAddingType] = useState<'text' | 'voice' | 'category' | null>(null)
  const [newChannelName, setNewChannelName] = useState('')
  const [addingError, setAddingError] = useState('')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; msg: Message } | null>(null)
  const [channelMenu, setChannelMenu] = useState<{ x: number; y: number; ch: Channel } | null>(null)
  const [iconPickerChannelId, setIconPickerChannelId] = useState<string | null>(null)
  const [sidebarMenu, setSidebarMenu] = useState<{ x: number; y: number } | null>(null)
  const [userAdminCache, setUserAdminCache] = useState<Record<string, boolean>>({})
  const [allProfiles, setAllProfiles] = useState<PublicProfile[]>([])
  const [renamingChannelId, setRenamingChannelId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [loadMsgError, setLoadMsgError] = useState('')
  const [activeTimeout, setActiveTimeout] = useState<UserTimeout | null>(null)
  const [commandNotice, setCommandNotice] = useState('')
  const [showAvatarEditor, setShowAvatarEditor] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false)
  const [activeView, setActiveView] = useState<'chat' | 'reals' | 'ai' | 'dm'>(() =>
    sharedRealId ? 'reals' : initialMode === 'ai' ? 'ai' : 'chat'
  )
  const [selectedProfile, setSelectedProfile] = useState<PublicProfile | null>(null)
  const [activeDirectMessage, setActiveDirectMessage] = useState<{ conversationId: string; profile: PublicProfile } | null>(null)
  const [activeGroupMessage, setActiveGroupMessage] = useState<GroupConversationSummary | null>(null)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [pendingNotificationChannelId, setPendingNotificationChannelId] = useState<string | null>(null)
  const [focusedRealId, setFocusedRealId] = useState<string | null>(sharedRealId)
  const [reportUsername, setReportUsername] = useState<string | null>(null)
  const [showServerMenu, setShowServerMenu] = useState(false)
  const [currentProfile, setCurrentProfile] = useState<Profile>(profile)
  const [servers, setServers] = useState<ChatServer[]>([])
  const [activeServerId, setActiveServerId] = useState(() => localStorage.getItem('skoolchat_active_server') || '')
  const [serverMemberIds, setServerMemberIds] = useState<Set<string>>(new Set([profile.userId]))
  const [inviteNotice, setInviteNotice] = useState('')
  const [showInviteCreator, setShowInviteCreator] = useState(false)
  const [avatarCache, setAvatarCache] = useState<Record<string, { color?: string; emoji?: string; url?: string; displayName?: string }>>({})
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set())
  const [settings, setSettings] = useState<UISettings>(() => loadSettings(profile.userId))

  // Load settings from Supabase on mount (overrides localStorage if server has data)
  useEffect(() => {
    api.getSettings().then(remote => {
      if (remote) {
        const merged = { ...DEFAULT_SETTINGS, ...remote } as UISettings
        setSettings(merged)
        saveSettings(profile.userId, merged)
        applySettings(merged)
      }
    }).catch(() => {})
  }, [])

  // Members sidebar
  const [showMembers, setShowMembers] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024)
  const [onlineMembers, setOnlineMembers] = useState<{ userId: string; username: string; isAdmin: boolean; isOwner: boolean }[]>([])
  const closeMembersOnMobile = () => {
    if (!window.matchMedia('(min-width: 1024px)').matches) setShowMembers(false)
  }

  // Mention autocomplete
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [slashIndex, setSlashIndex] = useState(0)

  // Reply state
  const [replyingTo, setReplyingTo] = useState<{ id: string; username: string; content: string } | null>(null)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)
  const [showAIProviderPicker, setShowAIProviderPicker] = useState(false)

  // Media attachment state
  const [attachPreview, setAttachPreview] = useState<string | null>(null)
  const [attachType, setAttachType] = useState<'image' | 'video'>('image')
  const [attachUrl, setAttachUrl] = useState<string | null>(null)
  const [attachUploading, setAttachUploading] = useState(false)
  const [attachError, setAttachError] = useState('')
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [reactionPicker, setReactionPicker] = useState<{ messageId: string; x: number; y: number } | null>(null)
  const [reactionError, setReactionError] = useState('')

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const replyHighlightTimerRef = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const inputValueRef = useRef('')
  const inputSyncTimerRef = useRef<number | null>(null)
  const addInputRef = useRef<HTMLInputElement>(null)
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const mediaUploadVersionRef = useRef(0)
  const [showServerSettings, setShowServerSettings] = useState(false)
  const [serverSettingsTab, setServerSettingsTab] = useState<'profile' | 'roles'>('profile')
  const [showServerTagPicker, setShowServerTagPicker] = useState(false)
  const [permissionsChannel, setPermissionsChannel] = useState<Channel | null>(null)
  const [canSendChannel, setCanSendChannel] = useState(true)
  const [rolePermissions, setRolePermissions] = useState({
    manageChannels: false,
    manageMessages: false,
    createInvites: false,
    manageRoles: false,
    manageServer: false,
  })
  const activeServer = servers.find(server => server.id === activeServerId) || null
  const isMainServerStaff = !!activeServer?.is_system && (currentProfile.isOwner || currentProfile.isAdmin)
  const unreadNotificationCount = notifications.filter(notification => !notification.read_at).length

  const refreshNotifications = useCallback(() => {
    api.getNotifications().then(setNotifications).catch(() => {})
  }, [])

  const openDirectMessage = useCallback(async (targetProfile: PublicProfile, conversationId?: string | null) => {
    const id = conversationId || await api.getOrCreateDirectConversation(targetProfile.userId)
    setSelectedProfile(null)
    setNotificationsOpen(false)
    setActiveGroupMessage(null)
    setActiveDirectMessage({ conversationId: id, profile: targetProfile })
    setActiveView('dm')
    setShowMembers(false)
  }, [])

  useEffect(() => {
    refreshNotifications()
    const channel = supabase.channel(`notifications:${currentProfile.userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${currentProfile.userId}` }, refreshNotifications)
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [currentProfile.userId, refreshNotifications])

  useEffect(() => {
    if (!pendingNotificationChannelId) return
    const channel = channels.find(channel => channel.id === pendingNotificationChannelId)
    if (!channel) return
    setActiveChannel(channel)
    setActiveView('chat')
    setNotificationsOpen(false)
    setPendingNotificationChannelId(null)
  }, [channels, pendingNotificationChannelId])
  const canManageChannels = isMainServerStaff || rolePermissions.manageChannels
  const canManageMessages = isMainServerStaff || rolePermissions.manageMessages
  const canCreateInvites = isMainServerStaff || rolePermissions.createInvites
  const canManageRoles = isMainServerStaff || rolePermissions.manageRoles
  const canManageServer = isMainServerStaff || rolePermissions.manageServer
  const serverProfiles = useMemo(
    () => allProfiles
      .filter(entry => serverMemberIds.has(entry.userId))
      .map(entry => activeServer?.is_system ? entry : { ...entry, isAdmin: false, isOwner: false }),
    [activeServer?.is_system, allProfiles, serverMemberIds],
  )
  const dragSrcRef = useRef<{ kind: 'channel' | 'category'; id: string; fromCategoryId: string | null } | null>(null)

  // Keep ordinary typing in the native textarea instead of re-rendering the
  // entire message history on every keypress. Programmatic edits still update
  // both the DOM value and React state immediately.
  const setInput = useCallback((value: string) => {
    if (inputSyncTimerRef.current) {
      window.clearTimeout(inputSyncTimerRef.current)
      inputSyncTimerRef.current = null
    }
    inputValueRef.current = value
    if (textareaRef.current && textareaRef.current.value !== value) {
      textareaRef.current.value = value
    }
    setInputState(value)
  }, [])

  useEffect(() => () => {
    if (inputSyncTimerRef.current) window.clearTimeout(inputSyncTimerRef.current)
  }, [])

  const insertEmoji = (emoji: string) => {
    const textarea = textareaRef.current
    const currentValue = textarea?.value ?? inputValueRef.current
    const start = textarea?.selectionStart ?? currentValue.length
    const end = textarea?.selectionEnd ?? currentValue.length
    setInput(`${currentValue.slice(0, start)}${emoji}${currentValue.slice(end)}`)
    setEmojiPickerOpen(false)
    window.requestAnimationFrame(() => {
      const cursor = start + emoji.length
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(cursor, cursor)
    })
  }

  const navigateToReply = useCallback((messageId: string) => {
    const target = document.getElementById(`message-${messageId}`)
    if (!target) return

    if (replyHighlightTimerRef.current) window.clearTimeout(replyHighlightTimerRef.current)
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedMessageId(messageId)
    replyHighlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId(null)
      replyHighlightTimerRef.current = null
    }, 1800)
  }, [])

  useEffect(() => () => {
    if (replyHighlightTimerRef.current) window.clearTimeout(replyHighlightTimerRef.current)
  }, [])

  // Apply settings (theme, colors) whenever they change
  useEffect(() => {
    applySettings(settings)
  }, [settings])

  const loadServers = useCallback(async (preferredId?: string) => {
    const next = await api.getServers()
    setServers(next)
    const requested = preferredId || activeServerId
    const selected = next.find(server => server.id === requested) || next[0]
    if (selected) {
      setActiveServerId(selected.id)
      localStorage.setItem('skoolchat_active_server', selected.id)
    }
    return next
  }, [activeServerId])

  useEffect(() => { void loadServers() }, [])

  useEffect(() => {
    if (!activeServerId) return
    localStorage.setItem('skoolchat_active_server', activeServerId)
    api.getServerMemberIds(activeServerId)
      .then(ids => setServerMemberIds(new Set(ids)))
      .catch(() => setServerMemberIds(new Set([currentProfile.userId])))
    Promise.all([
      api.hasServerPermission('manage_channels', activeServerId),
      api.hasServerPermission('manage_messages', activeServerId),
      api.hasServerPermission('create_invites', activeServerId),
      api.hasServerPermission('manage_roles', activeServerId),
      api.hasServerPermission('manage_server', activeServerId),
    ]).then(([manageChannels, manageMessages, createInvites, manageRoles, manageServer]) => setRolePermissions({
      manageChannels,
      manageMessages,
      createInvites,
      manageRoles,
      manageServer,
    }))
  }, [activeServerId])

  useEffect(() => {
    if (activeServer && !activeServer.is_system && (activeView === 'reals' || activeView === 'ai')) {
      setActiveView('chat')
    }
  }, [activeServer?.id, activeServer?.is_system, activeView])

  useEffect(() => {
    if (!activeServer?.welcome_message) return
    const key = `skoolchat_welcome_seen:${activeServer.id}`
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, '1')
    setInviteNotice(activeServer.welcome_message)
  }, [activeServer?.id, activeServer?.welcome_message])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)')
    const handleLayoutChange = (event: MediaQueryListEvent | MediaQueryList) => {
      setShowMembers(event.matches)
      if (event.matches) setMobileChannelsOpen(false)
    }
    handleLayoutChange(desktop)
    desktop.addEventListener('change', handleLayoutChange)
    return () => desktop.removeEventListener('change', handleLayoutChange)
  }, [])

  // ── Presence tracking ──
  useEffect(() => {
    if (!activeServerId) return
    setOnlineMembers([])
    const ch = supabase.channel(`app-presence:${activeServerId}`, {
      config: { presence: { key: profile.userId } },
    })
    ch
      .on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState<{ userId: string; username: string; isAdmin: boolean; isOwner: boolean }>()
        const list: { userId: string; username: string; isAdmin: boolean; isOwner: boolean }[] = []
        for (const presences of Object.values(state)) {
          presences.forEach((p) => {
            if (!list.find(m => m.userId === p.userId)) {
              list.push({ userId: p.userId, username: p.username, isAdmin: p.isAdmin, isOwner: p.isOwner })
            }
          })
        }
        setOnlineMembers(list)
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await ch.track({
            userId: profile.userId,
            username: profile.username,
            isAdmin: isMainServerStaff && profile.isAdmin,
            isOwner: isMainServerStaff && profile.isOwner,
          })
        }
      })
    return () => { supabase.removeChannel(ch) }
  }, [activeServerId, isMainServerStaff, profile.userId, profile.username, profile.isAdmin, profile.isOwner])

  const handleSaveSettings = (s: UISettings) => {
    setSettings(s)
    saveSettings(currentProfile.userId, s)
    applySettings(s)
    api.saveSettings(s as unknown as Record<string, unknown>).catch(() => {})
    setShowSettings(false)
  }

  const sorted = useMemo(
    () => filterAccessibleChannels(channels, canManageChannels)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [canManageChannels, channels]
  )
  const sortedChannels = sorted
  const categories = useMemo(() => sorted.filter(c => c.type === 'category'), [sorted])
  const uncategorized = useMemo(() => sorted.filter(c => c.type !== 'category' && !c.category_id), [sorted])
  const channelsInCategory = useMemo(() => {
    const map: Record<string, Channel[]> = {}
    sorted.filter(c => c.type !== 'category' && c.category_id).forEach(c => {
      if (!map[c.category_id!]) map[c.category_id!] = []
      map[c.category_id!].push(c)
    })
    return map
  }, [sorted])

  // ── Load channels ──
  const loadChannels = useCallback(async () => {
    if (!activeServerId) return []
    const { channels: ch } = await api.getChannels(activeServerId)
    const list = filterAccessibleChannels(
      (ch || []) as Channel[],
      canManageChannels
    )
    setChannels(list)
    return list
  }, [activeServerId, canManageChannels])

  useEffect(() => {
    // Load all registered profiles once for mention validation
    const loadProfiles = async () => {
      const [bannedUserIds, visibleTags] = await Promise.all([
        api.getBannedUserIds().catch(() => []),
        api.getVisibleServerTags(),
      ])
      const bannedIds = new Set(bannedUserIds)
      let { data, error } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_color, avatar_emoji, avatar_url, bio, banner_color, banner_url, created_at, is_admin, is_owner, is_verified, can_be_pinged')
      if (error) {
        const fallback = await supabase
          .from('profiles')
          .select('id, username, display_name, avatar_color, avatar_emoji, avatar_url, bio, banner_color, created_at, is_admin, is_owner, is_verified, can_be_pinged')
        data = fallback.data?.map(row => ({ ...row, banner_url: null })) ?? null
      }
      if (data) {
        setAllProfiles(data.map(row => ({
          userId: row.id,
          username: row.username,
          displayName: row.display_name ?? '',
          avatarColor: row.avatar_color ?? undefined,
          avatarEmoji: row.avatar_emoji ?? undefined,
          avatarUrl: row.avatar_url ?? undefined,
          bio: row.bio ?? '',
          bannerColor: row.banner_color ?? '#B3241F',
          bannerUrl: row.banner_url ?? undefined,
          createdAt: row.created_at,
          isAdmin: row.is_admin ?? false,
          isOwner: row.is_owner ?? false,
          isVerified: row.is_verified ?? false,
          isBanned: bannedIds.has(row.id),
          canBePinged: row.can_be_pinged ?? true,
          serverTag: visibleTags[row.id]?.tag,
          serverTagColor: visibleTags[row.id]?.icon_color,
          serverTagServerName: visibleTags[row.id]?.server_name,
        })))
        const me = data.find(row => row.id === profile.userId)
        if (me) setCurrentProfile(current => ({
          ...current,
          isVerified: me.is_verified ?? false,
          bannerUrl: me.banner_url ?? undefined,
          serverTag: visibleTags[me.id]?.tag,
          serverTagColor: visibleTags[me.id]?.icon_color,
          serverTagServerName: visibleTags[me.id]?.server_name,
        }))
      }
    }
    void loadProfiles()
    const channel = supabase.channel('profile-directory')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => void loadProfiles())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bans' }, () => void loadProfiles())
      .subscribe()
    const timer = window.setInterval(loadProfiles, 30000)
    const refresh = () => void loadProfiles()
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      void supabase.removeChannel(channel)
    }
  }, [])

  useEffect(() => {
    loadChannels().then((list) => {
      const first = list.find((c) => c.type === 'text' && (c.id === 'general' || c.name.toLowerCase() === 'general'))
        || list.find((c) => c.type === 'text')
      if (first) setActiveChannel(first)
    })
    const ch = supabase.channel('channels-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'channels' }, () => loadChannels())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadChannels])

  useEffect(() => {
    if (activeChannel) {
      const updated = channels.find((c) => c.id === activeChannel.id)
      if (updated) setActiveChannel(updated)
    }
  }, [channels])

  useEffect(() => {
    if (!activeChannel || activeChannel.type !== 'text') {
      setCanSendChannel(true)
      return
    }
    void api.canSendToChannel(activeChannel.id).then(setCanSendChannel)
  }, [activeChannel?.id, activeChannel?.type])

  // ── Load messages ──
  const loadMessages = useCallback(async (channelId: string, signal?: { cancelled: boolean }) => {
    setLoadMsgError('')
    try {
      const { messages: msgs } = await api.getMessages(channelId)
      if (signal?.cancelled) return
      setMessages((msgs || []).map(normalizeMessage))
      const reactions = await api.getMessageReactions((msgs || []).map(message => message.id))
      if (signal?.cancelled) return
      setMessageReactions(reactions.reduce<Record<string, MessageReaction[]>>((grouped, reaction) => {
        grouped[reaction.message_id] = [...(grouped[reaction.message_id] || []), reaction]
        return grouped
      }, {}))
    } catch (err: any) {
      if (signal?.cancelled) return
      setLoadMsgError(err.message || 'Failed to load messages')
    }
  }, [])

  useEffect(() => {
    if (!activeChannel || activeChannel.type !== 'text') return
    const signal = { cancelled: false }
    setMessages([])
    setLoadMsgError('')
    loadMessages(activeChannel.id, signal)

    const channelId = activeChannel.id
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    const buildSub = () => {
      const sub = supabase.channel(`messages:${channelId}:${Date.now()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
          const msg = normalizeMessage(payload.new as Message)
          if (msg.user_id !== currentProfile.userId) {
            const senderEntry = serverProfilesRef.current.find(p => p.userId === msg.user_id)
            const senderIsAdmin = senderEntry ? (senderEntry.isAdmin || senderEntry.isOwner) : false
            if (isMentioned(msg.content, currentProfile.username, validUsernamesRef.current, senderIsAdmin)) {
              const a = pingAudio.current
              if (a) { a.currentTime = 0; a.play().catch(() => {}) }
            }
          }
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev
            // Replace matching local/optimistic placeholder
            const optIdx = prev.findIndex(
              (m) => (m.id.startsWith('opt-') || m.id.startsWith('local-')) && m.user_id === msg.user_id && m.content === msg.content
            )
            if (optIdx !== -1) {
              const next = [...prev]
              next[optIdx] = msg
              return next
            }
            return [...prev, msg]
          })
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
          const msg = normalizeMessage(payload.new as Message)
          setMessages((prev) => prev.map(m => m.id === msg.id ? msg : m))
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
          setMessages((prev) => prev.filter(m => m.id !== (payload.old as Message).id))
        })
        .subscribe((status) => {
          if (signal.cancelled) return
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            // Reload messages and reconnect after a short delay
            if (retryTimer) clearTimeout(retryTimer)
            retryTimer = setTimeout(() => {
              if (!signal.cancelled) loadMessages(channelId, signal)
            }, 2000)
          }
        })
      return sub
    }

    const sub = buildSub()
    return () => {
      signal.cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
      supabase.removeChannel(sub)
    }
  }, [activeChannel?.id, loadMessages])

  useEffect(() => {
    if (!activeChannel || activeChannel.type !== 'text') return
    const channel = supabase.channel(`message-reactions:${activeChannel.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, payload => {
        const reaction = payload.new as MessageReaction
        setMessageReactions(previous => {
          const current = previous[reaction.message_id] || []
          if (current.some(item => item.user_id === reaction.user_id && item.emoji === reaction.emoji)) return previous
          return { ...previous, [reaction.message_id]: [...current, reaction] }
        })
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, payload => {
        const reaction = payload.old as MessageReaction
        setMessageReactions(previous => ({
          ...previous,
          [reaction.message_id]: (previous[reaction.message_id] || [])
            .filter(item => !(item.user_id === reaction.user_id && item.emoji === reaction.emoji)),
        }))
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [activeChannel?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    let active = true
    const refreshTimeout = async () => {
      try {
        const timeout = await api.getMyTimeout()
        if (active) setActiveTimeout(timeout)
      } catch {
        // Database policies still enforce the timeout if this status check fails.
      }
    }
    void refreshTimeout()
    const channel = supabase.channel(`timeout-status-${currentProfile.userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timeouts', filter: `user_id=eq.${currentProfile.userId}` }, () => void refreshTimeout())
      .subscribe()
    const timer = window.setInterval(refreshTimeout, 10000)
    window.addEventListener('focus', refreshTimeout)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshTimeout)
      void supabase.removeChannel(channel)
    }
  }, [currentProfile.userId])

  // ── Fetch avatars for message authors ──
  useEffect(() => {
    const userIds = [...new Set(messages.map((m) => m.user_id))].filter(id => !id.startsWith('ai-'))
    const missing = userIds.filter((id) => !(id in avatarCache))
    if (!missing.length) return
    supabase.from('profiles').select('id, avatar_color, avatar_emoji, avatar_url, is_admin, display_name').in('id', missing).then(({ data }) => {
      if (!data) return
      setAvatarCache((prev) => {
        const next = { ...prev }
        data.forEach((r) => { next[r.id] = { color: r.avatar_color, emoji: r.avatar_emoji, url: r.avatar_url, displayName: r.display_name ?? '' } })
        return next
      })
      setUserAdminCache((prev) => {
        const next = { ...prev }
        data.forEach((r) => { next[r.id] = r.is_admin ?? false })
        return next
      })
    })
  }, [messages])

  const getAv = (userId: string) => {
    if (userId === currentProfile.userId) return { color: currentProfile.avatarColor, emoji: currentProfile.avatarEmoji, url: currentProfile.avatarUrl }
    return avatarCache[userId] || {}
  }

  const getDisplayName = (userId: string, fallbackUsername: string) => {
    if (userId === currentProfile.userId) return currentProfile.displayName || fallbackUsername
    return avatarCache[userId]?.displayName || fallbackUsername
  }

  const openUserProfile = (userId: string, username: string) => {
    if (username === SKOOL_AI_USERNAME) {
      setSelectedProfile({
        userId: SKOOL_AI_USER_ID,
        username: SKOOL_AI_USERNAME,
        displayName: SKOOL_AI_USERNAME,
        bio: 'The SKOOLchat AI assistant.',
        bannerColor: '#6C5CE7',
        isAdmin: false,
        isOwner: false,
        isVerified: false,
        isBanned: false,
        isBot: true,
      })
      return
    }
    if (userId === currentProfile.userId) {
      setSelectedProfile({
        userId: currentProfile.userId,
        username: currentProfile.username,
        displayName: currentProfile.displayName,
        avatarColor: currentProfile.avatarColor,
        avatarEmoji: currentProfile.avatarEmoji,
        avatarUrl: currentProfile.avatarUrl,
        bio: currentProfile.bio,
        bannerColor: currentProfile.bannerColor,
        bannerUrl: currentProfile.bannerUrl,
        createdAt: currentProfile.createdAt,
        isAdmin: isMainServerStaff && currentProfile.isAdmin,
        isOwner: isMainServerStaff && currentProfile.isOwner,
        isVerified: currentProfile.isVerified,
        isBanned: false,
        isServerOwner: activeServer?.owner_id === currentProfile.userId || (activeServer?.is_system && currentProfile.isOwner),
      })
      return
    }
    const selected = serverProfiles.find(entry => entry.userId === userId)
    if (selected) setSelectedProfile({
      ...selected,
      isServerOwner: activeServer?.owner_id === selected.userId || (activeServer?.is_system && selected.isOwner),
    })
  }

  // ── Send message ──
  const sendMessage = async (provider?: AIProvider) => {
    if (!activeChannel || sending) return
    const userText = (textareaRef.current?.value ?? inputValueRef.current).trim()
    if (/^\/timeout(?:\s|$)/i.test(userText)) {
      if (!isMainServerStaff) {
        setAttachError('Only admins and owners can timeout members.')
        return
      }
      const command = userText.match(/^\/timeout\s+@?([^\s@]+)\s+(\d+[smhd])$/i)
      const durationSeconds = command ? parseTimeoutDuration(command[2]) : null
      if (!command || !durationSeconds) {
        setAttachError('Use /timeout username 5m. Durations can use s, m, h, or d and must be between 10 seconds and 28 days.')
        return
      }
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        await api.timeoutUser(command[1], durationSeconds)
        setInput('')
        setMentionQuery(null)
        setCommandNotice(`@${command[1]} has been timed out for ${command[2].toLowerCase()}.`)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Could not timeout that member.')
      } finally {
        setSending(false)
      }
      return
    }
    if (/^\/untimeout(?:\s|$)/i.test(userText)) {
      if (!isMainServerStaff) {
        setAttachError('Only admins and owners can remove timeouts.')
        return
      }
      const command = userText.match(/^\/untimeout\s+@?([^\s@]+)$/i)
      if (!command) {
        setAttachError('Use /untimeout username.')
        return
      }
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        await api.clearTimeout(command[1])
        setInput('')
        setMentionQuery(null)
        setCommandNotice(`Timeout removed from @${command[1]}.`)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Could not remove that timeout.')
      } finally {
        setSending(false)
      }
      return
    }
    if (/^\/(?:ban|unban)(?:\s|$)/i.test(userText)) {
      if (!(activeServer?.is_system && currentProfile.isOwner)) {
        setAttachError('Only owners can ban or unban members.')
        return
      }
      const command = userText.match(/^\/(ban|unban)\s+@?([^\s@]+)(?:\s+([\s\S]+))?$/i)
      if (!command || (command[1].toLowerCase() === 'unban' && command[3])) {
        setAttachError('Use /ban username optional reason or /unban username.')
        return
      }
      const banning = command[1].toLowerCase() === 'ban'
      const reason = command[3]?.trim() || 'Banned directly by an owner.'
      if (reason.length > 2000) {
        setAttachError('The ban reason must be 2000 characters or fewer.')
        return
      }
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        const username = banning
          ? await api.banUser(command[2], reason)
          : await api.unbanUser(command[2])
        setInput('')
        setMentionQuery(null)
        setCommandNotice(banning
          ? `@${username} has been banned.`
          : `@${username} has been unbanned.`)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : `Could not ${banning ? 'ban' : 'unban'} that member.`)
      } finally {
        setSending(false)
      }
      return
    }
    if (/^\/(?:verify|unverify)(?:\s|$)/i.test(userText)) {
      if (!isMainServerStaff) {
        setAttachError('Only admins and owners can verify or unverify members.')
        return
      }
      const command = userText.match(/^\/(verify|unverify)\s+@?([^\s@]+)$/i)
      if (!command) {
        setAttachError('Use /verify username or /unverify username.')
        return
      }
      const verifying = command[1].toLowerCase() === 'verify'
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        const username = await api.setVerifiedByUsername(command[2], verifying)
        setInput('')
        setMentionQuery(null)
        setCommandNotice(verifying
          ? `@${username} is now verified.`
          : `Verification removed from @${username}.`)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Could not update verification.')
      } finally {
        setSending(false)
      }
      return
    }
    if (/^\/(?:grant|ungrant)(?:\s|$)/i.test(userText)) {
      if (!(activeServer?.is_system && currentProfile.isOwner)) {
        setAttachError('Only owners can grant or remove admin powers.')
        return
      }
      const command = userText.match(/^\/(grant|ungrant)\s+@?([^\s@]+)$/i)
      if (!command) {
        setAttachError('Use /grant username or /ungrant username.')
        return
      }
      const granting = command[1].toLowerCase() === 'grant'
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        const target = await api.setAdminByUsername(command[2], granting)
        setInput('')
        setMentionQuery(null)
        setCommandNotice(granting
          ? `@${target.username} now has admin powers.`
          : `Admin powers removed from @${target.username}.`)
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Could not update admin powers.')
      } finally {
        setSending(false)
      }
      return
    }
    if (/^\/report(?:\s|$)/i.test(userText)) {
      const command = userText.match(/^\/report\s+@?([^\s@]+)(?:\s+([\s\S]+))?$/i)
      if (!command) {
        setAttachError('Use /report username reason, or /report username to open the report form.')
        return
      }
      const inlineReason = command[2]?.trim() || ''
      if (inlineReason && inlineReason.length < 10) {
        setAttachError('The report reason must be at least 10 characters.')
        return
      }
      if (inlineReason.length > 2000) {
        setAttachError('The report reason must be 2000 characters or fewer.')
        return
      }
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        const target = await api.findReportTarget(command[1])
        if (target.id === currentProfile.userId) throw new Error('You cannot report yourself.')
        if (inlineReason) {
          await api.submitReport(target.username, 'Other', inlineReason)
          setInput('')
          setMentionQuery(null)
          setCommandNotice(`Report for @${target.username} submitted privately to the owners.`)
        } else {
          setReportUsername(target.username)
          setInput('')
          setMentionQuery(null)
        }
      } catch (e) {
        setAttachError(e instanceof Error ? e.message : 'Could not submit the report.')
      } finally { setSending(false) }
      return
    }
    if (/^\/suggestion(?:\s|$)/i.test(userText)) {
      const command = userText.match(/^\/suggestion\s+([\s\S]+)$/i)
      const suggestion = command?.[1].trim() || ''
      if (suggestion.length < 5 || suggestion.length > 2000) {
        setAttachError('Use /suggestion followed by an idea between 5 and 2000 characters.')
        return
      }
      setSending(true)
      setAttachError('')
      setCommandNotice('')
      try {
        await api.submitSuggestion(suggestion)
        setInput('')
        setMentionQuery(null)
        setCommandNotice('Suggestion submitted privately for owner review.')
      } catch (error) {
        setAttachError(error instanceof Error ? error.message : 'Could not submit your suggestion.')
      } finally {
        setSending(false)
      }
      return
    }
    if (activeTimeout && new Date(activeTimeout.expires_at).getTime() > Date.now()) {
      setAttachError(`You are timed out until ${new Date(activeTimeout.expires_at).toLocaleString()}. Slash commands are still available.`)
      return
    }
    if (!canSendChannel && !userText.startsWith('/')) {
      setAttachError(activeChannel.read_only
        ? 'This channel is read-only. Slash commands are still available.'
        : 'Your roles do not allow you to send messages in this channel.')
      return
    }
    if (!userText && !attachUrl) return
    const requestsAI = isSkoolAIChannel(activeChannel) || containsSkoolAIMention(userText)
    if (requestsAI && !provider) {
      setShowAIProviderPicker(true)
      return
    }
    setShowAIProviderPicker(false)

    let content = userText
    const aiReplyContext: AIReplyContext | undefined = replyingTo
      ? {
          username: replyingTo.username,
          content: replyingTo.content
            .replace(/\[reply:[^\]]+\]\n?/g, '')
            .replace(/\[attachment:([^\]]+)\]/g, 'Attached media: $1')
            .trim()
            .slice(0, 2000),
        }
      : undefined
    if (attachUrl) {
      content = content ? `${content}\n[attachment:${attachUrl}]` : `[attachment:${attachUrl}]`
    }
    if (!content) return

    if (replyingTo) {
      const preview = serializeReplyPreview(replyingTo.content)
      content = `[reply:${replyingTo.id}:${replyingTo.username}:${preview}]\n${content}`
    }

    const optimisticMsg: Message = {
      id: `opt-${Date.now()}`,
      channel_id: activeChannel.id,
      user_id: currentProfile.userId,
      username: currentProfile.username,
      content,
      created_at: new Date().toISOString(),
    }

    const pendingAttachmentUrl = attachUrl
    const pendingAttachmentPreview = attachPreview
    setInput('')
    setReplyingTo(null)
    setAttachPreview(null)
    setAttachUrl(null)
    setAttachError('')
    setSending(true)

    // Show immediately; realtime will replace it with the confirmed DB row
    setMessages((prev) => [...prev, optimisticMsg])

    try {
      const { message: confirmedMsg } = await api.sendMessage(activeChannel.id, content, currentProfile.username)
      if (pendingAttachmentPreview?.startsWith('blob:')) URL.revokeObjectURL(pendingAttachmentPreview)
      // Mark optimistic message as confirmed (realtime will replace with real DB row)
      setMessages((prev) => prev.map(m => m.id === optimisticMsg.id ? normalizeMessage({ ...optimisticMsg, ...confirmedMsg, id: m.id }) : m))

      // Auto-respond in the #skoolai channel to every message
      if (requestsAI && provider && !aiRespondingRef.current) {
        const channelId = activeChannel.id
        const mentionText = userText || content
        aiRespondingRef.current = true
        ;(async () => {
          try {
            const reply = await getSkoolAIResponse(mentionText, currentProfile.username, aiReplyContext, provider)
            const preview = serializeReplyPreview(content)
            const botContent = `[reply:${confirmedMsg.id}:${currentProfile.username}:${preview}]\n${reply}`
            await api.sendMessage(channelId, botContent, SKOOL_AI_USERNAME)
          } catch (e: any) {
            await api.sendMessage(channelId, `SKOOL AI error: ${e?.message || 'Something went wrong'}`, SKOOL_AI_USERNAME).catch(() => {})
          } finally {
            aiRespondingRef.current = false
          }
        })()
      }
    } catch (e: any) {
      // Insert failed — pull back the optimistic row and restore input
      setMessages((prev) => prev.filter(m => m.id !== optimisticMsg.id))
      setInput(userText)
      setAttachUrl(pendingAttachmentUrl)
      setAttachPreview(pendingAttachmentPreview)
      setAttachError(e?.message || 'Failed to send message — check your connection and try again.')
    } finally {
      setSending(false)
      textareaRef.current?.focus()
    }
  }

  // Set of valid usernames for mention validation
  const validUsernames = useMemo(
    () => new Set([
      ...serverProfiles
        .filter(canPingMember)
        .map(profile => profile.username.toLowerCase()),
      ...(canPingMember({ ...currentProfile, isBanned: false })
        ? [currentProfile.username.toLowerCase()]
        : []),
    ]),
    [serverProfiles, currentProfile]
  )
  const mentionProfileMap = useMemo(() => {
    const profiles = new Map(serverProfiles.map(profile => [profile.username.toLowerCase(), profile]))
    profiles.set(currentProfile.username.toLowerCase(), {
      userId: currentProfile.userId,
      username: currentProfile.username,
      displayName: currentProfile.displayName,
      avatarColor: currentProfile.avatarColor,
      avatarEmoji: currentProfile.avatarEmoji,
      avatarUrl: currentProfile.avatarUrl,
      bio: currentProfile.bio,
      bannerColor: currentProfile.bannerColor,
      bannerUrl: currentProfile.bannerUrl,
      createdAt: currentProfile.createdAt,
      isAdmin: isMainServerStaff && currentProfile.isAdmin,
      isOwner: isMainServerStaff && currentProfile.isOwner,
      isVerified: currentProfile.isVerified,
      canBePinged: currentProfile.canBePinged,
    })
    return profiles
  }, [isMainServerStaff, serverProfiles, currentProfile])
  const channelMap = useMemo(() => new Map(channels.filter(c => c.type === 'text').map(c => [c.name.toLowerCase(), c.id])), [channels])
  const navigateToChannel = useCallback((id: string) => {
    const ch = channels.find(c => c.id === id)
    if (ch) {
      setActiveView('chat')
      setActiveChannel(ch)
    }
  }, [channels])
  // Stable ref so realtime callbacks always see the latest value without needing re-subscription
  const validUsernamesRef = useRef(validUsernames)
  const serverProfilesRef = useRef(serverProfiles)
  useEffect(() => { validUsernamesRef.current = validUsernames }, [validUsernames])
  useEffect(() => { serverProfilesRef.current = serverProfiles }, [serverProfiles])

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.toLowerCase()
    const results: string[] = []
    // @everyone only available to admins and owners
    if ((isMainServerStaff || rolePermissions.manageServer) && 'everyone'.startsWith(q)) results.push('everyone')
    // @skoolai AI bot
    if ('skoolai'.startsWith(q)) results.push('skoolai')
    // Then registered users (excluding self)
    serverProfiles
      .filter(profile =>
        canPingMember(profile)
        && profile.username.toLowerCase().startsWith(q)
        && profile.username.toLowerCase() !== currentProfile.username.toLowerCase()
      )
      .slice(0, 5)
      .forEach(p => results.push(p.username))
    return results
  }, [isMainServerStaff, mentionQuery, rolePermissions.manageServer, serverProfiles, currentProfile.username])
  const slashMatch = input.match(/^\/([a-z]*)$/i)
  const slashQuery = slashMatch?.[1].toLowerCase() ?? null
  const slashSuggestions = useMemo(() => {
    if (slashQuery === null) return []
    return SLASH_COMMANDS.filter(command =>
      (!command.ownerOnly
        || (activeServer?.is_system && currentProfile.isOwner)
        || (command.adminAllowed && isMainServerStaff))
      && command.name.startsWith(slashQuery)
    )
  }, [activeServer?.is_system, currentProfile.isOwner, isMainServerStaff, slashQuery])

  const insertSlashCommand = (command: string) => {
    const next = `/${command} `
    setInput(next)
    setSlashIndex(0)
    setMentionQuery(null)
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(next.length, next.length)
    })
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    const cursor = e.target.selectionStart ?? val.length
    inputValueRef.current = val
    setShowAIProviderPicker(false)
    setCommandNotice('')

    if (inputSyncTimerRef.current) window.clearTimeout(inputSyncTimerRef.current)
    inputSyncTimerRef.current = window.setTimeout(() => {
      inputSyncTimerRef.current = null
      startTransition(() => {
        setInputState(val)
        setSlashIndex(0)

        // Detect @mention trigger after a short idle period so regular typing
        // never has to wait for the full chat timeline to reconcile.
        const before = val.slice(0, cursor)
        const match = before.match(/(?:^|[\s\n])@([\w!]*)$/)
        if (match) {
          setMentionQuery(match[1])
          setMentionIndex(0)
        } else {
          setMentionQuery(null)
        }
      })
    }, 80)
  }

  const insertMention = (username: string) => {
    const currentValue = textareaRef.current?.value ?? inputValueRef.current
    const cursor = textareaRef.current?.selectionStart ?? currentValue.length
    const before = currentValue.slice(0, cursor)
    const after = currentValue.slice(cursor)
    // Find the @partial at end of before and replace it
    const atIdx = before.lastIndexOf('@')
    const replaced = before.slice(0, atIdx) + `@${username} `
    const next = replaced + after
    setInput(next)
    setMentionQuery(null)
    setTimeout(() => {
      textareaRef.current?.focus()
      textareaRef.current?.setSelectionRange(replaced.length, replaced.length)
    }, 0)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (slashSuggestions.length > 0 && slashQuery !== null) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(index => Math.min(index + 1, slashSuggestions.length - 1)); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(index => Math.max(index - 1, 0)); return }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault()
        insertSlashCommand(slashSuggestions[slashIndex].name)
        return
      }
      if (e.key === 'Escape') { setInput(''); setSlashIndex(0); return }
    }
    if (mentionSuggestions.length > 0 && mentionQuery !== null) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex(i => Math.min(i + 1, mentionSuggestions.length - 1)); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIndex(i => Math.max(i - 1, 0)); return }
      if (e.key === 'Tab' || (e.key === 'Enter' && mentionSuggestions.length > 0)) {
        e.preventDefault()
        insertMention(mentionSuggestions[mentionIndex])
        return
      }
      if (e.key === 'Escape') { setMentionQuery(null); return }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage() }
  }

  // ── Media attachment ──
  const handleMediaSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) { setAttachError('Choose an image or video file.'); return }
    const limitMb = file.type.startsWith('video/') ? 12 : 10
    if (file.size > limitMb * 1024 * 1024) { setAttachError(`Media must be under ${limitMb} MB.`); return }
    setAttachType(file.type.startsWith('video/') ? 'video' : 'image')
    setAttachPreview(URL.createObjectURL(file))
    setAttachUrl(null)
    setAttachUploading(true)
    setAttachError('')
    const uploadVersion = ++mediaUploadVersionRef.current
    try {
      const url = await api.uploadMessageMedia(file)
      if (uploadVersion !== mediaUploadVersionRef.current) {
        await api.deleteUploadedMessageMedia(url)
        return
      }
      setAttachUrl(url)
    } catch (err: any) {
      if (uploadVersion !== mediaUploadVersionRef.current) return
      setAttachError(err.message || 'Upload failed — check that the avatars storage bucket exists in Supabase')
      // keep preview so user can see what failed; they can dismiss manually
    } finally {
      if (uploadVersion === mediaUploadVersionRef.current) {
        setAttachUploading(false)
        if (mediaInputRef.current) mediaInputRef.current.value = ''
      }
    }
  }

  const cancelAttach = () => {
    mediaUploadVersionRef.current += 1
    if (attachUrl) void api.deleteUploadedMessageMedia(attachUrl)
    if (attachPreview?.startsWith('blob:')) URL.revokeObjectURL(attachPreview)
    setAttachPreview(null)
    setAttachUrl(null)
    setAttachUploading(false)
    setAttachError('')
  }

  // ── Channel management ──
  const submitNewChannel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newChannelName.trim()) return
    setAddingError('')
    try {
      await api.addChannel(newChannelName, addingType as any, '', activeServerId)
      setAddingType(null); setNewChannelName('')
    } catch (err: any) { setAddingError(err.message) }
  }

  const cancelAdd = () => { setAddingType(null); setNewChannelName(''); setAddingError('') }
  const toggleReadOnly = async (ch: Channel) => { await api.setReadOnly(ch.id, !ch.read_only) }

  const handleDeleteMessage = async (messageId: string) => {
    setContextMenu(null)
    setMessages((prev) => prev.filter((m) => m.id !== messageId))
    setMessageReactions(previous => {
      const next = { ...previous }
      delete next[messageId]
      return next
    })
    await api.deleteMessage(messageId)
  }

  const handleEditMessage = async (messageId: string, content: string) => {
    setEditingId(null)
    const editedAt = new Date().toISOString()
    setMessages((prev) => prev.map((m) => m.id === messageId
      ? { ...m, content: content.trim(), edited_at: editedAt }
      : m))
    await api.editMessage(messageId, content)
  }

  const getContextMenuPosition = (x: number, y: number) => {
    const viewport = window.visualViewport
    const left = viewport?.offsetLeft ?? 0
    const top = viewport?.offsetTop ?? 0
    const width = viewport?.width ?? window.innerWidth
    const height = viewport?.height ?? window.innerHeight
    return {
      x: Math.max(left + 8, Math.min(x, left + width - 200)),
      y: Math.max(top + 8, Math.min(y, top + height - 220)),
    }
  }

  const canOpenMessageMenu = (msg: Message) => {
    return Boolean(msg.id)
  }

  const showMessageMenu = (msg: Message, x: number, y: number) => {
    if (!canOpenMessageMenu(msg)) return
    setContextMenu({ ...getContextMenuPosition(x, y), msg })
  }

  const deferTouchMenu = (openMenu: () => void) => {
    touchMenuGuardUntilRef.current = Date.now() + 500
    if (touchMenuTimerRef.current) clearTimeout(touchMenuTimerRef.current)
    touchMenuTimerRef.current = setTimeout(() => {
      touchMenuTimerRef.current = null
      openMenu()
    }, 50)
  }

  const guardTouchMenuClick = (e: React.MouseEvent) => {
    if (Date.now() >= touchMenuGuardUntilRef.current) return
    e.preventDefault()
    e.stopPropagation()
  }

  const openContextMenu = (e: React.MouseEvent, msg: Message) => {
    if (!canOpenMessageMenu(msg)) return
    e.preventDefault()
    showMessageMenu(msg, e.clientX, e.clientY)
  }

  const handleMessageTouchEnd = (e: React.TouchEvent, msg: Message) => {
    if (!canOpenMessageMenu(msg)) return
    const touch = e.changedTouches[0]
    const now = Date.now()
    const key = `message:${msg.id}`
    if (lastTouchRef.current?.key === key && now - lastTouchRef.current.time < 350) {
      e.preventDefault()
      e.stopPropagation()
      lastTouchRef.current = null
      const { clientX, clientY } = touch
      deferTouchMenu(() => showMessageMenu(msg, clientX, clientY))
      return
    }
    lastTouchRef.current = { key, time: now }
  }

  const openReactionPicker = (messageId: string, anchor: HTMLElement) => {
    const bounds = anchor.getBoundingClientRect()
    const pickerWidth = 288
    const pickerHeight = 280
    const x = Math.max(8, Math.min(bounds.left, window.innerWidth - pickerWidth - 8))
    const y = bounds.top > pickerHeight
      ? bounds.top - pickerHeight - 8
      : Math.min(bounds.bottom + 8, window.innerHeight - pickerHeight - 8)
    setReactionPicker({ messageId, x, y })
    setReactionError('')
  }

  const toggleMessageReaction = async (messageId: string, emoji: string) => {
    const previous = messageReactions[messageId] || []
    const hasReacted = previous.some(reaction =>
      reaction.user_id === currentProfile.userId && reaction.emoji === emoji
    )
    const optimistic: MessageReaction = {
      message_id: messageId,
      user_id: currentProfile.userId,
      emoji,
      created_at: new Date().toISOString(),
    }

    setMessageReactions(current => ({
      ...current,
      [messageId]: hasReacted
        ? (current[messageId] || []).filter(reaction =>
            !(reaction.user_id === currentProfile.userId && reaction.emoji === emoji)
          )
        : [...(current[messageId] || []), optimistic],
    }))
    setReactionPicker(null)
    setReactionError('')

    try {
      if (hasReacted) await api.removeMessageReaction(messageId, emoji)
      else await api.addMessageReaction(messageId, emoji)
    } catch (error) {
      setMessageReactions(current => ({ ...current, [messageId]: previous }))
      setReactionError(error instanceof Error ? error.message : 'Could not update that reaction.')
    }
  }

  const renderMessageReactions = (messageId: string, alignEnd = false) => {
    const reactions = messageReactions[messageId] || []
    if (!reactions.length) return null
    const groups = [...reactions.reduce((map, reaction) => {
      const group = map.get(reaction.emoji) || []
      group.push(reaction)
      map.set(reaction.emoji, group)
      return map
    }, new Map<string, MessageReaction[]>())]

    return (
      <div className={`mt-1 flex flex-wrap items-center gap-1 ${alignEnd ? 'justify-end' : ''}`}>
        {groups.map(([emoji, group]) => {
          const reacted = group.some(reaction => reaction.user_id === currentProfile.userId)
          return (
            <button
              key={emoji}
              onClick={event => {
                event.stopPropagation()
                void toggleMessageReaction(messageId, emoji)
              }}
              className={`flex h-7 min-w-9 items-center justify-center gap-1 rounded-lg border px-1.5 text-sm transition-colors ${
                reacted
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-fg)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:border-[var(--color-fg-dim)]'
              }`}
              aria-label={`${reacted ? 'Remove' : 'Add'} ${emoji} reaction. ${group.length} ${group.length === 1 ? 'reaction' : 'reactions'}`}
              aria-pressed={reacted}
              title={`${group.length} ${group.length === 1 ? 'reaction' : 'reactions'}`}
            >
              <span>{emoji}</span>
              <span className="text-[11px] font-semibold">{group.length}</span>
            </button>
          )
        })}
        <button
          onClick={event => {
            event.stopPropagation()
            openReactionPicker(messageId, event.currentTarget)
          }}
          className="flex size-7 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] transition-colors hover:border-[var(--color-fg-dim)] hover:text-[var(--color-fg)]"
          aria-label="Add another reaction"
          title="Add reaction"
        >
          <AddReactionIcon size={14} />
        </button>
      </div>
    )
  }

  const handleTouchAction = (
    e: React.TouchEvent,
    key: string,
    runSingle: () => void,
    runDouble: (x: number, y: number) => void,
  ) => {
    const touch = e.changedTouches[0]
    e.preventDefault()
    e.stopPropagation()

    const pending = pendingTouchTapRef.current
    if (pending?.key === key) {
      clearTimeout(pending.timer)
      pendingTouchTapRef.current = null
      runDouble(touch.clientX, touch.clientY)
      return
    }

    if (pending) {
      clearTimeout(pending.timer)
      pending.runSingle()
    }

    const timer = setTimeout(() => {
      if (pendingTouchTapRef.current?.key === key) {
        pendingTouchTapRef.current = null
        runSingle()
      }
    }, 300)
    pendingTouchTapRef.current = { key, timer, runSingle }
  }


  const handleChannelIcon = async (channelId: string, icon: string) => {
    setIconPickerChannelId(null)
    setChannels(prev => prev.map(c => c.id === channelId ? { ...c, icon } : c))
    await api.updateChannelIcon(channelId, icon)
  }

  // ── Drag handlers ──
  const handleChannelDrop = async (toId: string, toCategoryId: string | null) => {
    const src = dragSrcRef.current
    if (!src || src.kind !== 'channel') return
    dragSrcRef.current = null
    const { id: fromId, fromCategoryId } = src
    setChannels((prev) => {
      const next = prev.map(c => c.id === fromId ? { ...c, category_id: toCategoryId } : c)
      const group = next.filter(c => c.type !== 'category' && (toCategoryId ? c.category_id === toCategoryId : !c.category_id))
        .sort((a, b) => a.position - b.position)
      const fromIdx = group.findIndex(c => c.id === fromId)
      const toIdx = group.findIndex(c => c.id === toId)
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) {
        if (fromCategoryId !== toCategoryId) api.updateChannelCategory(fromId, toCategoryId)
        return next
      }
      const [moved] = group.splice(fromIdx, 1)
      group.splice(toIdx, 0, moved)
      const reordered = group.map((ch, i) => ({ ...ch, position: i }))
      Promise.all([
        ...reordered.map(ch => api.updateChannelPosition(ch.id, ch.position)),
        fromCategoryId !== toCategoryId ? api.updateChannelCategory(fromId, toCategoryId) : Promise.resolve()
      ])
      return next.map(c => reordered.find(r => r.id === c.id) ?? c)
    })
  }

  const handleDropOnCategory = (categoryId: string) => {
    const src = dragSrcRef.current
    if (!src || src.kind !== 'channel') return
    dragSrcRef.current = null
    const { id: fromId, fromCategoryId } = src
    if (fromCategoryId === categoryId) return
    setChannels((prev) => prev.map(c => c.id === fromId ? { ...c, category_id: categoryId } : c))
    api.updateChannelCategory(fromId, categoryId)
  }

  const handleCategoryDrop = (toId: string) => {
    const src = dragSrcRef.current
    if (!src || src.kind !== 'category') return
    dragSrcRef.current = null
    const fromId = src.id
    if (fromId === toId) return
    setChannels((prev) => {
      const cats = prev.filter(c => c.type === 'category').sort((a, b) => a.position - b.position)
      const fromIdx = cats.findIndex(c => c.id === fromId)
      const toIdx = cats.findIndex(c => c.id === toId)
      if (fromIdx === -1 || toIdx === -1) return prev
      const [moved] = cats.splice(fromIdx, 1)
      cats.splice(toIdx, 0, moved)
      const reordered = cats.map((ch, i) => ({ ...ch, position: i }))
      Promise.all(reordered.map(ch => api.updateChannelPosition(ch.id, ch.position)))
      return prev.map(c => reordered.find(r => r.id === c.id) ?? c)
    })
  }

  const deleteChannel = async (ch: Channel) => {
    setChannelMenu(null)
    const label = ch.type === 'category' ? `the category "${ch.name}"` : `#${ch.name}? This removes all its messages`
    if (!confirm(`Delete ${label}?`)) return
    await api.deleteChannel(ch.id)
    if (activeChannel?.id === ch.id) setActiveChannel(sortedChannels.find((c) => c.type === 'text' && c.id !== ch.id) || null)
  }

  const handleRenameChannel = async (ch: Channel) => {
    const clean = ch.type === 'category'
      ? renameValue.trim()
      : renameValue.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
    if (!clean || clean === ch.name) { setRenamingChannelId(null); return }
    setRenamingChannelId(null)
    await api.renameChannel(ch.id, clean)
  }

  const handleSetIcon = async (channelId: string, icon: string) => {
    setIconPickerChannelId(null)
    setChannelMenu(null)
    setChannels((prev) => prev.map(c => c.id === channelId ? { ...c, icon } : c))
    await api.updateChannelIcon(channelId, icon)
  }

  const grouped = useMemo(() => {
    return messages.map((msg, i) => {
      const prev = messages[i - 1]
      const showDate = !prev || !isSameDay(prev.created_at, msg.created_at)
      const forceHeader = settings.noGrouping
      const showHeader = forceHeader || !prev || showDate || prev.user_id !== msg.user_id ||
        new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60 * 1000
      return { ...msg, showHeader, showDate }
    })
  }, [messages, settings.noGrouping])

  // Font size mapping
  const msgFontSize = settings.fontSize === 'small' ? 'text-xs' : settings.fontSize === 'large' ? 'text-base' : 'text-sm'

  // ── Channel row ──
  const ChannelRow = ({ ch, categoryId }: { ch: Channel; categoryId: string | null }) => {
    const isVoice = ch.type === 'voice'
    const active = isVoice
      ? activeVoiceChannel?.channelId === ch.id && activeVoiceChannel.serverId === activeServerId
      : activeChannel?.id === ch.id
    const isRenaming = renamingChannelId === ch.id

    const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.stopPropagation()
      e.currentTarget.style.borderTopColor = 'transparent'
      const src = dragSrcRef.current
      if (!src || src.kind !== 'channel') return
      handleChannelDrop(ch.id, categoryId)
    }

    const channelIcon = ch.icon
      ? <span className="text-sm leading-none">{ch.icon}</span>
      : isVoice ? <SpeakerIcon size={14} /> : <HashIcon size={14} />

    return (
      <div
        data-channel-row
        className="group relative border-t-2 border-transparent mx-2"
        draggable={canManageChannels && !isRenaming}
        onDragStart={(e) => { dragSrcRef.current = { kind: 'channel', id: ch.id, fromCategoryId: categoryId }; e.currentTarget.style.opacity = '0.4' }}
        onDragEnd={(e) => { dragSrcRef.current = null; e.currentTarget.style.opacity = '1' }}
        onDragOver={(e) => { if (dragSrcRef.current?.kind === 'channel') { e.preventDefault(); e.stopPropagation(); e.currentTarget.style.borderTopColor = 'var(--color-accent)' } }}
        onDragLeave={(e) => { e.currentTarget.style.borderTopColor = 'transparent' }}
        onDrop={(e) => { e.stopPropagation(); e.currentTarget.style.borderTopColor = 'transparent'; if (dragSrcRef.current?.kind === 'channel') handleChannelDrop(ch.id, categoryId) }}
        onContextMenu={(e) => {
          if (!canManageChannels) return
          e.preventDefault(); e.stopPropagation()
          setSidebarMenu(null); setChannelMenu({ ...getContextMenuPosition(e.clientX, e.clientY), ch })
        }}
      >
        {isRenaming ? (
          <form onSubmit={(e) => { e.preventDefault(); handleRenameChannel(ch) }} className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setRenamingChannelId(null) }}
              onBlur={() => handleRenameChannel(ch)}
              className="w-full bg-[var(--color-bg)] border border-[var(--color-accent)] rounded px-2 py-1 text-xs text-[var(--color-fg)] outline-none"
            />
            <p className="text-[10px] text-[var(--color-fg-muted)] mt-1">Enter · Esc to cancel</p>
          </form>
        ) : (
          <button
            onClick={() => {
              setActiveView('chat')
              if (isVoice) {
                setActiveVoiceChannel(active ? null : {
                  channelId: ch.id,
                  channelName: ch.name,
                  serverId: activeServerId,
                  serverName: activeServer?.name || 'SKOOLchat',
                })
              }
              else setActiveChannel(ch)
              setMobileChannelsOpen(false)
            }}
            onTouchEnd={canManageChannels ? (e) => handleTouchAction(
              e,
              `channel:${ch.id}`,
              () => {
                setActiveView('chat')
                if (isVoice) {
                  setActiveVoiceChannel(active ? null : {
                    channelId: ch.id,
                    channelName: ch.name,
                    serverId: activeServerId,
                    serverName: activeServer?.name || 'SKOOLchat',
                  })
                }
                else setActiveChannel(ch)
                setMobileChannelsOpen(false)
              },
              (x, y) => {
                deferTouchMenu(() => {
                  setSidebarMenu(null)
                  setChannelMenu({ ...getContextMenuPosition(x, y), ch })
                })
              },
            ) : undefined}
            className={`mobile-context-target touch-manipulation w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-sm transition-colors ${
              active ? 'bg-[var(--color-surface-2)] text-[var(--color-fg)]' : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]'
            }`}
          >
            {canManageChannels && <DragHandle />}
            <span className={`flex-shrink-0 ${active ? 'text-[var(--color-fg)]' : 'text-[var(--color-fg-dim)]'}`}>
              {channelIcon}
            </span>
            <span className="flex-1 text-left truncate font-medium">{ch.name}</span>
            {isSkoolAIChannel(ch) && <span className="text-[10px] bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded-full font-medium">AI</span>}
            {ch.read_only && <span className="text-red-400"><LockIcon size={10} /></span>}
          </button>
        )}
        {canManageChannels && !isRenaming && (
          <div className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 z-10">
            <button onClick={() => toggleReadOnly(ch)} title={ch.read_only ? 'Unlock' : 'Lock'}
              className={`p-1 rounded transition-colors ${ch.read_only ? 'text-red-400 hover:text-red-300' : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]'}`}>
              {ch.read_only ? <LockIcon size={13} /> : <UnlockIcon size={13} />}
            </button>
          </div>
        )}
      </div>
    )
  }

  // ── Category block ──
  const CategoryBlock = ({ cat }: { cat: Channel }) => {
    const isRenaming = renamingChannelId === cat.id
    const collapsed = collapsedCategories.has(cat.id)
    const children = channelsInCategory[cat.id] || []

    const onHeaderDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault(); e.stopPropagation()
      const el = e.currentTarget as HTMLElement
      el.style.borderTopColor = 'var(--color-accent)'
      el.style.backgroundColor = dragSrcRef.current?.kind === 'channel' ? 'var(--color-surface-2)' : 'transparent'
    }
    const onHeaderDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      const el = e.currentTarget as HTMLElement
      el.style.borderTopColor = 'transparent'
      el.style.backgroundColor = 'transparent'
    }
    const onHeaderDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault(); e.stopPropagation()
      const el = e.currentTarget as HTMLElement
      el.style.borderTopColor = 'transparent'
      el.style.backgroundColor = 'transparent'
      const src = dragSrcRef.current
      if (!src) return
      if (src.kind === 'category') handleCategoryDrop(cat.id)
      else handleDropOnCategory(cat.id)
    }

    return (
      <div className="mt-2 select-none">
        <div
          className="group flex items-center gap-1 px-1 py-0.5 mx-2 rounded cursor-pointer border-t-2 border-transparent transition-colors"
          draggable={canManageChannels && !isRenaming}
          onDragStart={(e) => { dragSrcRef.current = { kind: 'category', id: cat.id, fromCategoryId: null }; e.currentTarget.style.opacity = '0.5' }}
          onDragEnd={(e) => { dragSrcRef.current = null; e.currentTarget.style.opacity = '1' }}
          onDragOver={onHeaderDragOver}
          onDragLeave={onHeaderDragLeave}
          onDrop={onHeaderDrop}
          onContextMenu={(e) => {
            if (!canManageChannels) return
            e.preventDefault(); e.stopPropagation()
            setSidebarMenu(null); setChannelMenu({ ...getContextMenuPosition(e.clientX, e.clientY), ch: cat })
          }}
          onTouchEnd={canManageChannels && !isRenaming ? (e) => {
            if ((e.target as HTMLElement).closest('button, input, form')) return
            handleTouchAction(
              e,
              `category:${cat.id}`,
              () => setCollapsedCategories(prev => {
                const next = new Set(prev)
                next.has(cat.id) ? next.delete(cat.id) : next.add(cat.id)
                return next
              }),
              (x, y) => {
                deferTouchMenu(() => {
                  setSidebarMenu(null)
                  setChannelMenu({ ...getContextMenuPosition(x, y), ch: cat })
                })
              },
            )
          } : undefined}
          onClick={() => !isRenaming && setCollapsedCategories(prev => {
            const next = new Set(prev)
            next.has(cat.id) ? next.delete(cat.id) : next.add(cat.id)
            return next
          })}
        >
          {canManageChannels && (
            <span className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"><DragHandle /></span>
          )}
          <span className={`transition-transform duration-150 flex-shrink-0 text-[var(--color-fg-dim)] ${collapsed ? '-rotate-90' : ''}`}>
            <ChevronDown size={10} />
          </span>
          {isRenaming ? (
            <form onSubmit={(e) => { e.preventDefault(); handleRenameChannel(cat) }} onClick={(e) => e.stopPropagation()} className="flex-1">
              <input autoFocus value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setRenamingChannelId(null) }}
                onBlur={() => handleRenameChannel(cat)}
                className="w-full bg-[var(--color-bg)] border border-[var(--color-accent)] rounded px-1 py-0.5 text-[11px] text-[var(--color-fg)] outline-none uppercase font-bold"
              />
            </form>
          ) : (
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)] flex-1 truncate">{cat.name}</span>
          )}
          {canManageChannels && !isRenaming && (
            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => { setAddingType('text'); setNewChannelName(''); setTimeout(() => addInputRef.current?.focus(), 50) }}
                title="Add channel"
                className="p-0.5 rounded hover:text-[var(--color-fg)] text-[var(--color-fg-dim)] transition-colors"
              >
                <PlusIcon size={11} />
              </button>
              <button onClick={() => { setRenamingChannelId(cat.id); setRenameValue(cat.name) }}
                className="p-0.5 rounded hover:text-[var(--color-fg)] text-[var(--color-fg-dim)] transition-colors">
                <EditIcon size={11} />
              </button>
              <button onClick={() => deleteChannel(cat)}
                className="p-0.5 rounded hover:text-red-400 text-[var(--color-fg-dim)] transition-colors">
                <TrashIcon size={11} />
              </button>
            </div>
          )}
        </div>

        {!collapsed && (
          <div>
            {children.map(ch => <ChannelRow key={ch.id} ch={ch} categoryId={cat.id} />)}
            {canManageChannels && (
              <div
                className="h-2 mx-2 rounded border border-transparent transition-colors"
                onDragOver={(e) => { if (dragSrcRef.current?.kind === 'channel') { e.preventDefault(); e.stopPropagation(); e.currentTarget.style.borderColor = 'var(--color-accent)' } }}
                onDragLeave={(e) => { e.currentTarget.style.borderColor = 'transparent' }}
                onDrop={(e) => { e.stopPropagation(); e.currentTarget.style.borderColor = 'transparent'; handleDropOnCategory(cat.id) }}
              />
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className="app-shell size-full flex overflow-hidden"
      style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-fg)' }}
      onClick={() => { setContextMenu(null); setChannelMenu(null); setSidebarMenu(null); setIconPickerChannelId(null); setShowServerMenu(false); setEmojiPickerOpen(false); setReactionPicker(null) }}
    >
      <ServerRail
        servers={servers}
        activeServerId={activeServerId}
        onHome={() => {
          setActiveDirectMessage(null)
          setActiveGroupMessage(null)
          setActiveView('dm')
          setMobileChannelsOpen(false)
          setShowMembers(false)
        }}
          onSelect={serverId => {
            setActiveServerId(serverId)
            setActiveChannel(null)
            setActiveView('chat')
            setMobileChannelsOpen(false)
          }}
          onCreated={serverId => {
            void loadServers(serverId)
            setActiveServerId(serverId)
            setActiveChannel(null)
            setActiveView('chat')
          }}
      />
      {/* Hidden media input */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={handleMediaSelect}
      />

      {/* Modals */}
      {showAvatarEditor && (
        <AvatarEditor
          profile={currentProfile}
          onSave={(updated) => {
            setCurrentProfile((p) => ({ ...p, ...updated }))
            setAvatarCache((prev) => ({ ...prev, [currentProfile.userId]: { color: updated.avatarColor, emoji: updated.avatarEmoji, url: updated.avatarUrl } }))
            setShowAvatarEditor(false)
          }}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}

      {reportUsername && <ReportModal username={reportUsername} onClose={() => setReportUsername(null)} />}
      {inviteNotice && (
        <div className="fixed bottom-5 left-1/2 z-[120] -translate-x-1/2 rounded-lg border border-border bg-surface-2 px-4 py-3 text-sm text-fg shadow-2xl" role="status">
          {inviteNotice}
          <button onClick={() => setInviteNotice('')} className="ml-3 text-fg-muted hover:text-fg" aria-label="Dismiss">×</button>
        </div>
      )}
      {showInviteCreator && activeServer && (
        <ServerInviteDialog
          serverId={activeServer.id}
          serverName={activeServer.name}
          onClose={() => setShowInviteCreator(false)}
        />
      )}
      {showServerSettings && activeServer && (
        <DiscordServerSettings
          server={activeServer}
          currentUserId={currentProfile.userId}
          isGlobalOwner={currentProfile.isOwner}
          canManageRoles={canManageRoles}
          canManageOverview={canManageServer}
          canCreateInvites={canCreateInvites}
          initialTab={serverSettingsTab}
          onClose={() => setShowServerSettings(false)}
          onSaved={() => { void loadServers(activeServer.id) }}
          onDeleted={() => { setShowServerSettings(false); void loadServers() }}
        />
      )}
      {showServerTagPicker && (
        <AccountServerTagPicker
          onClose={() => setShowServerTagPicker(false)}
          onChanged={() => {
            const refresh = () => window.dispatchEvent(new Event('focus'))
            refresh()
          }}
        />
      )}
      {permissionsChannel && (
        <ChannelSettings
          serverId={activeServerId}
          channel={permissionsChannel}
          onClose={() => setPermissionsChannel(null)}
          onSaved={() => {
            void api.getChannels(activeServerId).then(result => setChannels(result.channels as Channel[]))
            if (activeChannel?.id === permissionsChannel.id) {
              void api.canSendToChannel(permissionsChannel.id).then(setCanSendChannel)
            }
          }}
        />
      )}
      {notificationsOpen && (
        <NotificationsPanel
          notifications={notifications}
          onClose={() => setNotificationsOpen(false)}
          onRead={notification => {
            if (!notification.read_at) {
              void api.markNotificationRead(notification.id).then(refreshNotifications)
            }
          }}
          onOpen={notification => {
            if (notification.kind === 'direct_message') {
              const actor = allProfiles.find(profile => profile.userId === notification.actor_id)
                || serverProfiles.find(profile => profile.userId === notification.actor_id)
                || {
                  userId: notification.actor_id,
                  username: notification.actor_username,
                  displayName: notification.actor_display_name,
                  isAdmin: false,
                  isOwner: false,
                  isVerified: false,
                }
              void openDirectMessage(actor, notification.conversation_id)
              return
            }
            const mentionedChannel = channels.find(channel => channel.id === notification.channel_id)
            if (mentionedChannel) {
              setActiveChannel(mentionedChannel)
              setActiveView('chat')
              setNotificationsOpen(false)
            } else if (notification.channel_id) {
              void api.getChannelServerId(notification.channel_id).then(serverId => {
                if (!serverId) return
                setPendingNotificationChannelId(notification.channel_id)
                setActiveServerId(serverId)
              })
            }
          }}
        />
      )}
      {selectedProfile && (
        <UserProfileCard
          profile={selectedProfile}
          currentUserId={currentProfile.userId}
          isOnline={selectedProfile.userId === currentProfile.userId || onlineMembers.some(member => member.userId === selectedProfile.userId)}
          onClose={() => setSelectedProfile(null)}
          onMessage={profile => void openDirectMessage(profile).catch(error => setInviteNotice(error.message))}
          onOpenReal={(realId) => {
            setSelectedProfile(null)
            setFocusedRealId(realId)
            setActiveView('reals')
            setMobileChannelsOpen(false)
            closeMembersOnMobile()
          }}
        />
      )}

      {showSettings && (
        <UserSettings
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setShowSettings(false)}
          onOpenAvatar={() => { setShowSettings(false); setShowAvatarEditor(true) }}
          userId={currentProfile.userId}
          username={currentProfile.username}
          displayName={currentProfile.displayName || ''}
          bio={currentProfile.bio || ''}
          bannerColor={currentProfile.bannerColor || '#B3241F'}
          bannerUrl={currentProfile.bannerUrl}
          onDisplayNameSaved={(name) => setCurrentProfile(p => ({ ...p, displayName: name }))}
          onUsernameSaved={(username) => setCurrentProfile(profile => ({ ...profile, username }))}
          onProfileDetailsSaved={(details) => setCurrentProfile(p => ({ ...p, ...details }))}
          isAdmin={isMainServerStaff}
          isOwner={!!activeServer?.is_system && currentProfile.isOwner}
        />
      )}

      {/* Channel icon picker */}
      {iconPickerChannelId && (
        <div
          className="fixed z-50 bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-xl shadow-2xl p-3 w-64"
          style={{ left: channelMenu?.x ?? 100, top: (channelMenu?.y ?? 100) + 10 }}
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] mb-2">Choose Icon</p>
          <div className="grid grid-cols-10 gap-1">
            {CHANNEL_ICONS.map((ic) => (
              <button
                key={ic}
                onClick={() => handleChannelIcon(iconPickerChannelId, ic)}
                className="text-xl p-1 rounded hover:bg-[var(--color-surface-3)] transition-colors"
              >
                {ic}
              </button>
            ))}
          </div>
          <button
            onClick={() => handleChannelIcon(iconPickerChannelId, '')}
            className="w-full mt-2 text-xs text-[var(--color-fg-muted)] hover:text-[var(--color-accent)] transition-colors"
          >
            Reset to default icon
          </button>
        </div>
      )}

      {/* Channel context menu */}
      {channelMenu && canManageChannels && !iconPickerChannelId && (
        <div
          className="fixed z-50 bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-lg shadow-2xl py-1 w-48 text-sm"
          style={{ left: channelMenu.x, top: channelMenu.y }}
          onClickCapture={guardTouchMenuClick}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] border-b border-[var(--color-border)] mb-1">
            {channelMenu.ch.type === 'category' ? 'Category' : channelMenu.ch.type === 'voice' ? 'Voice Channel' : 'Text Channel'}
          </div>
          <button
            onClick={() => { setRenamingChannelId(channelMenu.ch.id); setRenameValue(channelMenu.ch.name); setChannelMenu(null) }}
            className="w-full text-left px-3 py-2 text-[var(--color-fg)] hover:bg-[var(--color-accent)] hover:text-white transition-colors flex items-center gap-2.5"
          >
            <EditIcon size={13} /> Edit Name
          </button>
          <button
            onClick={() => { setPermissionsChannel(channelMenu.ch); setChannelMenu(null) }}
            className="w-full text-left px-3 py-2 text-[var(--color-fg)] hover:bg-[var(--color-accent)] hover:text-white transition-colors flex items-center gap-2.5"
          >
            <LockIcon size={13} /> Channel Settings
          </button>
          {channelMenu.ch.type !== 'category' && (
            <button
              onClick={() => { setIconPickerChannelId(channelMenu.ch.id) }}
              className="w-full text-left px-3 py-2 text-[var(--color-fg)] hover:bg-[var(--color-accent)] hover:text-white transition-colors flex items-center gap-2.5"
            >
              <span className="text-sm">🎨</span> Change Icon
            </button>
          )}
          {channelMenu.ch.type !== 'category' && (
            <button
              onClick={() => { toggleReadOnly(channelMenu.ch); setChannelMenu(null) }}
              className="w-full text-left px-3 py-2 text-[var(--color-fg)] hover:bg-[var(--color-accent)] hover:text-white transition-colors flex items-center gap-2.5"
            >
              {channelMenu.ch.read_only ? <><UnlockIcon size={13} /> Unlock Channel</> : <><LockIcon size={13} /> Lock Channel</>}
            </button>
          )}
          <div className="h-px bg-[var(--color-border)] mx-2 my-1" />
          <button
            onClick={() => deleteChannel(channelMenu.ch)}
            className="w-full text-left px-3 py-2 text-red-400 hover:bg-red-500 hover:text-white transition-colors flex items-center gap-2.5"
          >
            <TrashIcon size={13} /> Delete {channelMenu.ch.type === 'category' ? 'Category' : 'Channel'}
          </button>
        </div>
      )}

      {/* Message context menu */}
      {contextMenu && (
        <div
          className="fixed z-50 bg-[var(--color-surface-2)] border border-[var(--color-border)] rounded-md shadow-2xl py-1 w-48 text-sm"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClickCapture={guardTouchMenuClick}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={event => {
              const messageId = contextMenu.msg.id
              setContextMenu(null)
              openReactionPicker(messageId, event.currentTarget)
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[var(--color-fg)] transition-colors hover:bg-[var(--color-accent)] hover:text-white"
          >
            <AddReactionIcon size={13} /> Add Reaction
          </button>
          {contextMenu.msg.user_id === currentProfile.userId && contextMenu.msg.username !== 'SKOOL AI' && (
            <button
              onClick={() => { setEditingId(contextMenu.msg.id); setEditContent(contextMenu.msg.content); setContextMenu(null) }}
              className="w-full text-left px-3 py-1.5 text-[var(--color-fg)] hover:bg-[var(--color-accent)] hover:text-white transition-colors flex items-center gap-2.5"
            >
              <EditIcon size={13} /> Edit Message
            </button>
          )}
          {(contextMenu.msg.user_id === currentProfile.userId || canManageMessages) && (
            <button
              onClick={() => handleDeleteMessage(contextMenu.msg.id)}
              className="w-full text-left px-3 py-1.5 text-red-400 hover:bg-red-500 hover:text-white transition-colors flex items-center gap-2.5"
            >
              <TrashIcon size={13} /> Delete Message
            </button>
          )}
        </div>
      )}

      {reactionPicker && (
        <div
          className="fixed z-[80] w-72 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-2xl"
          style={{ left: reactionPicker.x, top: reactionPicker.y }}
          role="dialog"
          aria-label="Choose a message reaction"
          onClick={event => event.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Add reaction</p>
            <button
              onClick={() => setReactionPicker(null)}
              className="text-sm text-[var(--color-fg-muted)] transition-colors hover:text-[var(--color-fg)]"
              aria-label="Close reaction picker"
            >
              ×
            </button>
          </div>
          <div className="grid max-h-52 grid-cols-8 gap-1 overflow-y-auto">
            {EMOJI_CHOICES.map(emoji => {
              const reacted = (messageReactions[reactionPicker.messageId] || []).some(reaction =>
                reaction.user_id === currentProfile.userId && reaction.emoji === emoji
              )
              return (
                <button
                  key={emoji}
                  onClick={() => void toggleMessageReaction(reactionPicker.messageId, emoji)}
                  className={`flex aspect-square items-center justify-center rounded-lg text-xl transition-colors ${
                    reacted
                      ? 'bg-[var(--color-accent)]/20 ring-1 ring-[var(--color-accent)]'
                      : 'hover:bg-[var(--color-surface-2)]'
                  }`}
                  aria-label={`${reacted ? 'Remove' : 'Add'} ${emoji} reaction`}
                  aria-pressed={reacted}
                >
                  {emoji}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {activeView !== 'dm' && (mobileChannelsOpen || showMembers) && (
        <button
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm lg:hidden"
          onClick={() => { setMobileChannelsOpen(false); setShowMembers(false) }}
          aria-label="Close navigation"
        />
      )}

      {/* ── Channel sidebar ── */}
      <aside
        className={`${activeView === 'dm' ? 'hidden' : 'chat-channel-sidebar'} fixed inset-y-0 left-0 z-50 w-[min(19rem,86vw)] flex-col flex-shrink-0 transition-transform duration-300 lg:relative lg:inset-auto lg:z-auto lg:w-60 lg:translate-x-0 ${activeView === 'dm' ? '' : 'flex'} ${mobileChannelsOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ backgroundColor: 'var(--color-surface)' }}
        onContextMenu={(e) => {
          if (!canManageChannels) return
          if ((e.target as HTMLElement).closest('[data-channel-row]')) return
          e.preventDefault()
          setChannelMenu(null)
          setSidebarMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        {/* Server header */}
        <div className="relative flex-shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); setShowServerMenu(v => !v) }}
            className="w-full h-12 flex items-center px-4 shadow-md border-b transition-colors"
            style={{ borderColor: 'var(--color-border)', backgroundColor: showServerMenu ? 'var(--color-surface-2)' : 'transparent' }}
          >
            <span className="font-bold flex-1 truncate text-left" style={{ color: 'var(--color-fg)' }}>
              {activeServer?.name || <>SKOOL<span style={{ color: 'var(--color-accent)' }}>chat</span></>}
            </span>
            <span className={`transition-transform duration-200 ${showServerMenu ? 'rotate-180' : ''}`} style={{ color: 'var(--color-fg-muted)' }}>
              <ChevronDown size={14} />
            </span>
          </button>

          {showServerMenu && (
            <div
              className="absolute left-3 top-[calc(100%+0.5rem)] z-[70] max-h-[calc(100vh-5rem)] w-72 overflow-y-auto rounded-lg border border-border bg-surface-2 p-2 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2 pb-2 pt-1">
                <p className="truncate text-xs font-semibold text-fg">{activeServer?.name || 'SKOOLchat'}</p>
                <p className="mt-0.5 text-[10px] text-fg-muted">Server menu</p>
              </div>

              <div className="space-y-0.5">
                <ServerMenuButton
                  icon="invite"
                  label="Invite People"
                  onClick={() => {
                    setShowServerMenu(false)
                    setShowInviteCreator(true)
                  }}
                />
                {canManageServer && <ServerMenuButton icon="settings" label="Server Settings" onClick={() => { setShowServerMenu(false); setServerSettingsTab('profile'); setShowServerSettings(true) }} />}
                {canManageRoles && <ServerMenuButton icon="roles" label="Roles & Permissions" onClick={() => { setShowServerMenu(false); setServerSettingsTab('roles'); setShowServerSettings(true) }} />}
                {canManageChannels && (
                  <>
                    <ServerMenuButton icon="channel" label="Create Channel" onClick={() => { setShowServerMenu(false); setAddingType('text'); setTimeout(() => addInputRef.current?.focus(), 50) }} />
                    <ServerMenuButton icon="category" label="Create Category" onClick={() => { setShowServerMenu(false); setAddingType('category'); setTimeout(() => addInputRef.current?.focus(), 50) }} />
                  </>
                )}
                <ServerMenuButton icon="discover" label="Server Discovery" onClick={() => { setShowServerMenu(false); document.getElementById('skoolchat-server-discovery')?.click() }} />
              </div>

              <div className="my-2 h-px bg-border" />

              <div className="space-y-0.5">
                <ServerMenuButton icon="bell" label="Notification Settings" onClick={() => { setShowServerMenu(false); setShowSettings(true) }} />
                <ServerMenuButton icon="tag" label="Server Tag" onClick={() => { setShowServerMenu(false); setShowServerTagPicker(true) }} />
                <ServerMenuButton
                  icon="info"
                  label="Copy Server Info"
                  onClick={() => {
                    if (!activeServer) return
                    void navigator.clipboard.writeText(`${activeServer.name}\nServer ID: ${activeServer.id}`)
                    setInviteNotice('Server name and ID copied.')
                    setShowServerMenu(false)
                  }}
                />
                {activeServer?.is_system && (
                  <ServerMenuButton icon="external" label="Open DogeUB Proxy" onClick={() => { window.open('https://s3.amazonaws.com/deltamath-demo/index.html', '_blank', 'noopener,noreferrer'); setShowServerMenu(false) }} />
                )}
              </div>

              {servers.length > 1 && (
                <>
                  <div className="my-2 h-px bg-border" />
                  <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-fg-muted">Switch server</p>
                  <div className="max-h-36 space-y-0.5 overflow-y-auto">
                    {servers.map(server => (
                      <button
                        key={server.id}
                        onClick={() => {
                          setActiveServerId(server.id)
                          setActiveChannel(null)
                          setActiveView('chat')
                          setShowServerMenu(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-fg-muted hover:bg-surface-3 hover:text-fg"
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-md text-[9px] font-semibold text-white" style={{ backgroundColor: server.icon_color }}>{server.name.slice(0, 2).toUpperCase()}</span>
                        <span className="min-w-0 flex-1 truncate">{server.name}</span>
                        {server.id === activeServerId && <span className="size-1.5 rounded-full bg-accent" />}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {activeServer && !activeServer.is_system && activeServer.owner_id !== currentProfile.userId && (
                <>
                  <div className="my-2 h-px bg-border" />
                  <ServerMenuButton
                    icon="leave"
                    label="Leave Server"
                    danger
                    onClick={() => {
                      if (!confirm(`Leave ${activeServer.name}?`)) return
                      void api.leaveServer(activeServer.id)
                        .then(() => loadServers())
                        .catch(err => setInviteNotice(err.message))
                      setShowServerMenu(false)
                    }}
                  />
                </>
              )}

              <button
                onClick={() => { setShowServerMenu(false); document.getElementById('skoolchat-add-server')?.click() }}
                className="mt-2 flex w-full items-center justify-center rounded-md border border-border py-2 text-xs font-medium text-fg-muted hover:bg-surface-3 hover:text-fg lg:hidden"
              >
                Create or join a server
              </button>
            </div>
          )}
        </div>

        {/* Channel list */}
        <div
          className="flex-1 overflow-y-auto py-2"
          onContextMenu={(e) => {
            if (!canManageChannels) return
            if ((e.target as HTMLElement).closest('[data-channel-row]')) return
            e.preventDefault()
            setChannelMenu(null)
            setSidebarMenu({ x: e.clientX, y: e.clientY })
          }}
        >
          {uncategorized.map(ch => <ChannelRow key={ch.id} ch={ch} categoryId={null} />)}
          {categories.map((cat) => <CategoryBlock key={cat.id} cat={cat} />)}

          {activeServer?.is_system && <div className="mx-2 mt-4 border-t border-[var(--color-border)] pt-3">
            <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Apps</p>
            <button
              onClick={() => {
                setActiveView('ai')
                setMobileChannelsOpen(false)
                closeMembersOnMobile()
              }}
              className={`mb-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                activeView === 'ai'
                  ? 'bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                  : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]'
              }`}
            >
              <span className="flex size-7 items-center justify-center rounded-lg bg-purple-500/20 text-purple-200">✦</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">SKOOLAI</span>
                <span className="block text-[10px] text-[var(--color-fg-dim)]">Shared AI rooms</span>
              </span>
            </button>
            <button
              onClick={() => {
                setActiveView('reals')
                setMobileChannelsOpen(false)
                closeMembersOnMobile()
              }}
              className={`mb-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                activeView === 'reals'
                  ? 'bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                  : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]'
              }`}
            >
              <span className="flex size-7 items-center justify-center rounded-lg bg-[var(--color-accent)] text-white">
                <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="m10 9 5 3-5 3Z" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">SKOOLreals</span>
                <span className="block text-[10px] text-[var(--color-fg-dim)]">Community videos</span>
              </span>
            </button>
            <a
              href="https://s3.amazonaws.com/deltamath-demo/index.html"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm text-[var(--color-fg-muted)] no-underline hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)] transition-colors"
            >
              <span className="flex size-7 items-center justify-center rounded-lg bg-[var(--color-surface-3)] text-[var(--color-accent)]">
                <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-[var(--color-fg)]">DogeUB Proxy</span>
                <span className="block text-[10px] text-[var(--color-fg-dim)]">Open in a new tab</span>
              </span>
              <svg className="size-3 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 4h6v6M20 4 10 14" />
                <path d="M20 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4" />
              </svg>
            </a>
          </div>}
          {/* Admin quick-add button */}
          {canManageChannels && !addingType && (
            <button
              onClick={() => { setAddingType('text'); setTimeout(() => addInputRef.current?.focus(), 50) }}
              className="flex items-center gap-2 mx-2 mt-3 px-2 py-1.5 rounded text-xs font-medium transition-colors"
              style={{ color: 'var(--color-fg-muted)' }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-fg)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}
            >
              <PlusIcon size={12} />
              Add Channel
            </button>
          )}

          {/* Inline add form */}
          {addingType && (
            <form onSubmit={submitNewChannel} className="px-2 py-1 mx-2 mt-2">
              <p className="text-[10px] font-bold mb-1 uppercase" style={{ color: 'var(--color-fg-muted)' }}>
                {addingType === 'category' ? 'New Category' : addingType === 'voice' ? 'New Voice Channel' : 'New Text Channel'}
              </p>
              <div className="flex gap-1 mb-1.5">
                {(['text', 'voice', 'category'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAddingType(t)}
                    className="flex-1 text-[10px] py-1 rounded capitalize transition-colors"
                    style={{
                      backgroundColor: addingType === t ? 'var(--color-accent)' : 'var(--color-surface-3)',
                      color: addingType === t ? '#fff' : 'var(--color-fg-muted)',
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <input
                ref={addInputRef}
                value={newChannelName}
                onChange={(e) => {
                  const v = e.target.value
                  setNewChannelName(addingType === 'category' ? v : v.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                }}
                placeholder={addingType === 'category' ? 'Category name' : addingType === 'voice' ? 'new-voice' : 'new-channel'}
                className="w-full rounded px-2 py-1 text-xs outline-none"
                style={{ backgroundColor: 'var(--color-border)', border: '1px solid var(--color-accent)', color: 'var(--color-fg)' }}
              />
              {addingError && <p className="text-red-400 text-[10px] mt-1">{addingError}</p>}
              <div className="flex gap-1 mt-1.5">
                <button type="submit" className="flex-1 text-white text-[11px] py-1 rounded font-medium" style={{ backgroundColor: 'var(--color-accent)' }}>Create</button>
                <button type="button" onClick={cancelAdd} className="flex-1 text-[11px] py-1 rounded" style={{ backgroundColor: 'var(--color-surface-3)', color: 'var(--color-fg-muted)' }}>Cancel</button>
              </div>
            </form>
          )}
        </div>

        {/* User panel */}
        <div className="h-[52px] flex items-center px-2 gap-2 flex-shrink-0" style={{ backgroundColor: 'var(--color-surface-2)' }}>
          <button onClick={() => openUserProfile(currentProfile.userId, currentProfile.username)} className="rounded-full hover:ring-2 transition-all flex-shrink-0" style={{ outlineColor: 'var(--color-accent)' }}>
            <Avatar
              userId={currentProfile.userId}
              username={currentProfile.username}
              avColor={currentProfile.avatarColor}
              avEmoji={currentProfile.avatarEmoji}
              avUrl={currentProfile.avatarUrl}
              size={32}
            />
          </button>
          <button className="flex-1 min-w-0 text-left" onClick={() => openUserProfile(currentProfile.userId, currentProfile.username)}>
            <p className="text-sm font-semibold truncate leading-tight" style={{ color: 'var(--color-fg)' }}>
              {currentProfile.displayName || currentProfile.username}
            </p>
            <p className="text-[11px] leading-tight truncate" style={{ color: 'var(--color-fg-muted)' }}>
              {activeServer?.is_system && currentProfile.isOwner
                ? <span className="text-yellow-400">Owner</span>
                : activeServer?.is_system && currentProfile.isAdmin
                ? <span style={{ color: 'var(--color-accent)' }}>Admin</span>
                : currentProfile.displayName
                ? <span className="font-mono">@{currentProfile.username}</span>
                : 'Online'}
            </p>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setNotificationsOpen(true)}
              title="Notifications"
              aria-label={`${unreadNotificationCount} unread notifications`}
              className="relative rounded p-1.5 text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg"
            >
              <BellIcon filled={unreadNotificationCount > 0} />
              {unreadNotificationCount > 0 && (
                <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold leading-4 text-white">
                  {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                </span>
              )}
            </button>
            <button
              title={!activeVoiceChannel ? 'Join a voice channel to use your microphone' : voiceMuted ? 'Unmute' : 'Mute'}
              aria-label={!activeVoiceChannel ? 'Microphone unavailable' : voiceMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={voiceMuted}
              disabled={!activeVoiceChannel}
              onClick={() => setVoiceMuted(muted => !muted)}
              className="p-1.5 rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40"
              style={{ color: voiceMuted ? 'var(--color-accent)' : 'var(--color-fg-muted)' }}
            >
              <MuteIcon />
            </button>
            <button onClick={() => setShowSettings(true)} title="Settings" className="p-1.5 rounded transition-colors" style={{ color: 'var(--color-fg-muted)' }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-fg)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}>
              <SettingsIcon />
            </button>
          </div>
        </div>
      </aside>

      {activeView === 'dm' && (
        <DirectMessagesSidebar
          profiles={allProfiles}
          currentUserId={currentProfile.userId}
          activeConversationId={activeDirectMessage?.conversationId}
          activeGroupId={activeGroupMessage?.id}
          onlineUserIds={new Set(onlineMembers.map(member => member.userId))}
          chatOpen={!!activeDirectMessage || !!activeGroupMessage}
          onStart={profile => void openDirectMessage(profile).catch(error => setInviteNotice(error.message))}
          onSelectGroup={conversation => {
            setActiveDirectMessage(null)
            setActiveGroupMessage(conversation)
            setShowMembers(false)
          }}
          onSelect={conversation => {
            const profile = allProfiles.find(profile => profile.userId === conversation.otherUserId) || {
              userId: conversation.otherUserId,
              username: conversation.username,
              displayName: conversation.displayName,
              avatarUrl: conversation.avatarUrl,
              avatarColor: conversation.avatarColor,
              avatarEmoji: conversation.avatarEmoji,
              isAdmin: false,
              isOwner: false,
              isVerified: false,
            }
            void openDirectMessage(profile, conversation.conversationId)
          }}
        />
      )}

      {/* ── Main content ── */}
      <div className="chat-main-shell flex flex-1 min-w-0 overflow-hidden">
        <div className={`${activeView === 'dm' && !activeDirectMessage && !activeGroupMessage ? 'hidden lg:flex' : 'flex'} flex-col flex-1 min-w-0 overflow-hidden`} style={{ backgroundColor: 'var(--color-bg)' }}>
          {activeVoiceChannel && (
            <VoiceChannel
              key={`${activeVoiceChannel.serverId}:${activeVoiceChannel.channelId}`}
              channelId={activeVoiceChannel.channelId}
              channelName={activeVoiceChannel.channelName}
              serverId={activeVoiceChannel.serverId}
              serverName={activeVoiceChannel.serverName}
              muted={voiceMuted}
              profile={currentProfile}
              avatarCache={avatarCache}
              onMutedChange={setVoiceMuted}
              onLeave={() => setActiveVoiceChannel(null)}
            />
          )}
          {activeView === 'dm' && activeGroupMessage ? (
            <GroupDirectMessagePanel
              key={activeGroupMessage.id}
              conversation={activeGroupMessage}
              currentUserId={currentProfile.userId}
              profiles={allProfiles}
              onClose={() => setActiveGroupMessage(null)}
            />
          ) : activeView === 'dm' && activeDirectMessage ? (
            <DirectMessagePanel
              key={activeDirectMessage.conversationId}
              conversationId={activeDirectMessage.conversationId}
              currentUserId={currentProfile.userId}
              otherProfile={activeDirectMessage.profile}
              onClose={() => {
                setActiveDirectMessage(null)
                refreshNotifications()
              }}
            />
          ) : activeView === 'dm' ? (
            <div className="flex size-full flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-accent text-white">
                <svg className="size-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                  <path d="M4 5h16v11H8l-4 3V5Z" />
                  <path d="M8 9h8M8 12h5" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold text-fg">Your Direct Messages</h2>
              <p className="mt-2 max-w-sm text-sm text-fg-muted">Choose a conversation or find someone to start messaging.</p>
            </div>
          ) : activeView === 'reals' ? (
            <SkoolReals
              profile={currentProfile}
              focusRealId={focusedRealId}
              onFocusHandled={() => setFocusedRealId(null)}
              onOpenChannels={() => {
                setMobileChannelsOpen(true)
                closeMembersOnMobile()
              }}
            />
          ) : activeView === 'ai' ? (
            <SkoolAIRooms
              profile={currentProfile}
              onOpenChannels={() => {
                setMobileChannelsOpen(true)
                closeMembersOnMobile()
              }}
            />
          ) : activeChannel ? (
            <>
              {/* Channel header */}
              <div className="h-12 flex items-center px-2.5 sm:px-4 gap-2 sm:gap-3 shadow-md border-b flex-shrink-0" style={{ borderColor: 'var(--color-border)' }}>
                <button
                  onClick={() => { setMobileChannelsOpen(true); closeMembersOnMobile() }}
                  className="p-2 rounded-lg text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] lg:hidden"
                  aria-label="Open channels"
                >
                  <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                </button>
                <span style={{ color: 'var(--color-fg-muted)' }}>
                  {activeChannel.icon
                    ? <span className="text-xl leading-none">{activeChannel.icon}</span>
                    : activeChannel.type === 'voice' ? <SpeakerIcon size={20} /> : <HashIcon size={20} />
                  }
                </span>
                <span className="font-bold truncate" style={{ color: 'var(--color-fg)' }}>{activeChannel.name}</span>
                {isSkoolAIChannel(activeChannel) && (
                  <span className="hidden sm:inline text-xs bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded-full font-medium">AI Assistant</span>
                )}
                {activeChannel.read_only && (
                  <span className="text-xs text-red-400 flex items-center gap-1 bg-red-400/10 px-2 py-0.5 rounded-full">
                    <LockIcon size={10} /> read-only
                  </span>
                )}
                {activeChannel.description && (
                  <>
                    <div className="hidden md:block w-px h-5" style={{ backgroundColor: 'var(--color-surface-2)' }} />
                    <span className="hidden md:inline text-sm truncate" style={{ color: 'var(--color-fg-muted)' }}>{activeChannel.description}</span>
                  </>
                )}
                <div className="flex-1" />
                <button
                  onClick={() => { setShowMembers(v => !v); setMobileChannelsOpen(false) }}
                  title={showMembers ? 'Hide member list' : 'Show member list'}
                  className="p-1.5 rounded transition-colors"
                  style={{ color: showMembers ? 'var(--color-fg)' : 'var(--color-fg-muted)', backgroundColor: showMembers ? 'var(--color-surface-2)' : 'transparent' }}
                >
                  <UsersIcon size={18} />
                </button>
              </div>

              {/* Messages */}
              <div
                className="flex-1 overflow-y-auto px-2 sm:px-4 py-3 sm:py-4 space-y-0.5"
                style={{ fontSize: settings.fontSize === 'small' ? 13 : settings.fontSize === 'large' ? 16 : 14 }}
              >
                {/* AI channel welcome */}
                {loadMsgError && (
                  <div className="flex flex-col items-center justify-center py-16 gap-3">
                    <p className="text-sm font-semibold text-red-400">Couldn't load messages</p>
                    <p className="text-xs text-center max-w-sm" style={{ color: 'var(--color-fg-muted)' }}>
                      {loadMsgError.includes('permission') || loadMsgError.includes('policy') || loadMsgError.includes('RLS')
                        ? 'Row Level Security is blocking reads. Run the SQL fix in Supabase → SQL Editor (see chat for details).'
                        : loadMsgError}
                    </p>
                    <button
                      onClick={() => loadMessages(activeChannel.id)}
                      className="text-xs px-3 py-1.5 rounded-lg border transition-colors"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-fg-muted)' }}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {!loadMsgError && isSkoolAIChannel(activeChannel) && messages.length === 0 && (
                  <div className="flex flex-col items-start pt-8 pb-4">
                    <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4 text-4xl"
                      style={{ background: 'linear-gradient(135deg, #6C5CE7, #a855f7)' }}>
                      🤖
                    </div>
                    <h2 className="text-2xl font-bold mb-2" style={{ color: 'var(--color-fg)' }}>SKOOL AI</h2>
                    <p className="text-sm" style={{ color: 'var(--color-fg-muted)' }}>
                      Ask me anything — math, study tips, school subjects, homework help, or just say hi!
                    </p>
                  </div>
                )}

                {!loadMsgError && !isSkoolAIChannel(activeChannel) && messages.length === 0 && (
                  <div className="flex flex-col items-start pt-12 pb-4">
                    <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4" style={{ backgroundColor: 'var(--color-surface-3)', color: 'var(--color-fg)' }}>
                      <HashIcon size={32} />
                    </div>
                    <h2 className="text-2xl font-bold mb-2" style={{ color: 'var(--color-fg)' }}>Welcome to #{activeChannel.name}!</h2>
                    <p className="text-sm" style={{ color: 'var(--color-fg-muted)' }}>This is the start of the #{activeChannel.name} channel.</p>
                  </div>
                )}

                {grouped.map((msg) => {
                  const isOwn = msg.user_id === currentProfile.userId
                  const av = getAv(msg.user_id)
                  const isEditing = editingId === msg.id
                  const isBot = msg.username === 'SKOOL AI'
                  const displayName = isBot ? msg.username : getDisplayName(msg.user_id, msg.username)
                  const hasDisplayName = !isBot && displayName !== msg.username
                  const senderProfile = isOwn ? currentProfile : serverProfiles.find(x => x.userId === msg.user_id)
                  const senderIsOwner = !isBot && !!activeServer?.is_system && (senderProfile?.isOwner ?? false)
                  const senderIsServerOwner = !isBot && (
                    activeServer?.owner_id === msg.user_id
                    || (activeServer?.is_system && senderIsOwner)
                  )
                  const senderIsAdminOnly = !isBot && !!activeServer?.is_system && !senderIsOwner && (senderProfile?.isAdmin ?? (userAdminCache[msg.user_id] ?? false))
                  const senderIsAdmin = senderIsOwner || senderIsAdminOnly
                  const senderNameColor = isBot ? '#a78bfa' : senderIsOwner ? '#facc15' : senderIsAdminOnly ? '#f87171' : 'var(--color-fg)'

                  // Bubble style
                  if (settings.bubbles) {
                    return (
                      <div
                        key={msg.id}
                        id={`message-${msg.id}`}
                        className={`group relative mobile-context-target touch-manipulation flex gap-2 rounded-lg ${isOwn && !isBot ? 'flex-row-reverse' : 'flex-row'} ${settings.compact ? 'mt-1' : 'mt-2'} ${settings.animateMessages ? 'msg-animate' : ''} ${highlightedMessageId === msg.id ? 'reply-target-highlight' : ''}`}
                        onContextMenu={(e) => openContextMenu(e, msg)}
                        onTouchEnd={(e) => handleMessageTouchEnd(e, msg)}
                      >
                        {settings.showAvatars && (msg.showHeader || settings.noGrouping) && (
                          <div
                            className="flex-shrink-0 mt-auto cursor-pointer"
                            role="button"
                            tabIndex={0}
                            onClick={() => openUserProfile(msg.user_id, msg.username)}
                            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') openUserProfile(msg.user_id, msg.username) }}
                          >
                            <Avatar userId={msg.user_id} username={msg.username} avColor={av.color} avEmoji={av.emoji} avUrl={av.url} size={28} />
                          </div>
                        )}
                        <div className={`max-w-[88%] sm:max-w-[70%] ${isOwn && !isBot ? 'items-end' : 'items-start'} flex flex-col gap-0.5`}>
                          {(msg.showHeader || settings.noGrouping) && (
                            <span
                              className="text-[11px] font-semibold px-1 flex items-baseline gap-1.5 cursor-pointer hover:underline"
                              style={{ color: senderNameColor }}
                              onClick={() => openUserProfile(msg.user_id, msg.username)}
                            >
                              {displayName}
                              {senderIsServerOwner && <span title="Server Owner" aria-label="Server Owner">👑</span>}
                              {!isBot && <VerifiedBadge verified={senderProfile?.isVerified} className="size-3.5" />}
                              {!isBot && <ServerTagBadge tag={senderProfile?.serverTag} color={senderProfile?.serverTagColor} title={senderProfile?.serverTagServerName} />}
                              {hasDisplayName && <span className="text-[10px] font-normal opacity-60">@{msg.username}</span>}
                            </span>
                          )}
                          <div
                            className={`liquid-message-bubble ${isOwn && !isBot ? 'liquid-message-bubble-accent' : ''} rounded-2xl px-3 py-2 ${settings.compact ? 'py-1' : 'py-2'} ${isOwn && !isBot ? 'rounded-tr-sm' : 'rounded-tl-sm'}`}
                            style={{
                              backgroundColor: isOwn && !isBot ? 'var(--color-accent)' : 'var(--color-surface-2)',
                              color: isOwn && !isBot ? '#fff' : 'var(--color-fg)',
                            }}
                          >
                            <p className={`leading-relaxed ${msgFontSize} whitespace-pre-wrap break-words`}>
                              {renderContent(msg.content, currentProfile.username, validUsernames, senderIsAdmin, channelMap, navigateToChannel, mentionProfileMap, openUserProfile, navigateToReply)}
                              {msg.edited_at && <span className="ml-1 text-[10px] opacity-60">(edited)</span>}
                            </p>
                          </div>
                          {(() => { const u = extractFirstUrl(msg.content); return u ? <MessageEmbed key={u} url={u} /> : null })()}
                          {renderMessageReactions(msg.id, isOwn && !isBot)}
                          {(settings.alwaysTimestamps || settings.noGrouping) && (
                            <span className="text-[10px] px-1" style={{ color: 'var(--color-fg-dim)' }}>{formatTime(msg.created_at)}</span>
                          )}
                        </div>
                        <button
                          onClick={event => {
                            event.stopPropagation()
                            openReactionPicker(msg.id, event.currentTarget)
                          }}
                          className={`absolute top-0 hidden -translate-y-1/2 items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 text-[var(--color-fg-muted)] shadow-lg transition-colors hover:text-[var(--color-fg)] group-hover:flex ${
                            isOwn && !isBot ? 'left-10' : 'right-4'
                          }`}
                          title="Add reaction"
                          aria-label="Add reaction"
                        >
                          <AddReactionIcon size={15} />
                        </button>
                      </div>
                    )
                  }

                  // Classic Discord-style
                  return (
                    <div key={msg.id}>
                      {msg.showDate && (
                        <div className="flex items-center gap-4 my-4">
                          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--color-border)' }} />
                          <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: 'var(--color-fg-muted)' }}>
                            {new Date(msg.created_at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
                          </span>
                          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--color-border)' }} />
                        </div>
                      )}

                      <div
                        id={`message-${msg.id}`}
                        className={`mobile-context-target touch-manipulation flex gap-2 sm:gap-4 px-2 sm:px-4 -mx-2 sm:-mx-4 rounded group relative ${msg.showHeader ? (settings.compact ? 'mt-2 pt-0.5' : 'mt-4 pt-0.5') : 'mt-0'} ${settings.animateMessages ? 'msg-animate' : ''} ${highlightedMessageId === msg.id ? 'reply-target-highlight' : ''} hover:opacity-95`}
                        style={{ backgroundColor: isMentioned(msg.content, currentProfile.username, validUsernames, senderIsAdmin) ? 'rgba(250,204,21,0.06)' : 'transparent' }}
                        onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface-2)')}
                        onMouseLeave={e => (e.currentTarget.style.backgroundColor = isMentioned(msg.content, currentProfile.username, validUsernames, senderIsAdmin) ? 'rgba(250,204,21,0.06)' : 'transparent')}
                        onContextMenu={(e) => openContextMenu(e, msg)}
                        onTouchEnd={(e) => handleMessageTouchEnd(e, msg)}
                      >
                        {/* Avatar or timestamp */}
                        <div className="flex-shrink-0 w-9 sm:w-10">
                          {(msg.showHeader || settings.noGrouping) && settings.showAvatars ? (
                            <button className="mt-0.5 block" onClick={() => openUserProfile(msg.user_id, msg.username)} aria-label={`View ${displayName}'s profile`}>
                              <Avatar userId={msg.user_id} username={msg.username} avColor={av.color} avEmoji={av.emoji} avUrl={av.url} size={40} />
                            </button>
                          ) : settings.showAvatars ? (
                            <span className="text-[11px] opacity-0 group-hover:opacity-100 transition-opacity mt-1 block text-right leading-5"
                              style={{ color: 'var(--color-fg-dim)' }}>
                              {formatTime(msg.created_at)}
                            </span>
                          ) : null}
                        </div>

                        <div className={`flex-1 min-w-0 ${settings.compact ? 'py-0' : 'py-0.5'}`}>
                          {(msg.showHeader || settings.noGrouping) && (
                            <div className="flex items-baseline gap-2 mb-1">
                              <span className="flex items-baseline gap-1.5">
                                <span
                                  className="font-semibold text-sm hover:underline cursor-pointer"
                                  style={{ color: senderNameColor }}
                                  onClick={() => openUserProfile(msg.user_id, msg.username)}
                                >
                                  {displayName}
                                  {senderIsServerOwner && <span className="ml-1" title="Server Owner" aria-label="Server Owner">👑</span>}
                                  {isBot && <span className="ml-1 text-[10px] bg-purple-500/20 text-purple-300 px-1 py-0.5 rounded font-medium align-middle">BOT</span>}
                                </span>
                                {!isBot && <VerifiedBadge verified={senderProfile?.isVerified} className="size-3.5" />}
                                {!isBot && <ServerTagBadge tag={senderProfile?.serverTag} color={senderProfile?.serverTagColor} title={senderProfile?.serverTagServerName} />}
                                {hasDisplayName && (
                                  <span className="text-[11px] font-mono" style={{ color: 'var(--color-fg-dim)' }}>@{msg.username}</span>
                                )}
                              </span>
                              {(settings.alwaysTimestamps || msg.showHeader) && (
                                <span className="text-[11px]" style={{ color: 'var(--color-fg-dim)' }}>{formatDate(msg.created_at)}</span>
                              )}
                            </div>
                          )}

                          {isEditing ? (
                            <form onSubmit={(e) => { e.preventDefault(); handleEditMessage(msg.id, editContent) }} className="mt-1">
                              <textarea
                                autoFocus
                                value={editContent}
                                onChange={(e) => setEditContent(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleEditMessage(msg.id, editContent) }
                                  if (e.key === 'Escape') setEditingId(null)
                                }}
                                className="w-full rounded px-3 py-2 text-sm outline-none resize-none"
                                style={{ backgroundColor: 'var(--color-surface-3)', color: 'var(--color-fg)', border: '1px solid var(--color-accent)' }}
                                rows={2}
                              />
                              <p className="text-xs mt-1" style={{ color: 'var(--color-fg-muted)' }}>
                                <span className="cursor-pointer hover:underline" style={{ color: 'var(--color-accent)' }} onClick={() => handleEditMessage(msg.id, editContent)}>Save</span>
                                {' · '}
                                <span className="cursor-pointer hover:underline" onClick={() => setEditingId(null)}>Cancel</span>
                              </p>
                            </form>
                          ) : (
                            <>
                              <p className={`${msgFontSize} leading-relaxed whitespace-pre-wrap break-words`} style={{ color: 'var(--color-fg)' }}>
                                {renderContent(msg.content, currentProfile.username, validUsernames, senderIsAdmin, channelMap, navigateToChannel, mentionProfileMap, openUserProfile, navigateToReply)}
                                {msg.edited_at && <span className="ml-1 text-[10px]" style={{ color: 'var(--color-fg-dim)' }}>(edited)</span>}
                              </p>
                              {(() => { const u = extractFirstUrl(msg.content); return u ? <MessageEmbed key={u} url={u} /> : null })()}
                              {renderMessageReactions(msg.id)}
                            </>
                          )}
                        </div>

                        {/* Hover actions */}
                        {!isEditing && (
                          <div className="absolute right-4 top-0 -translate-y-1/2 hidden group-hover:flex items-center rounded-md shadow-lg overflow-hidden"
                            style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                            <button
                              onClick={event => {
                                event.stopPropagation()
                                openReactionPicker(msg.id, event.currentTarget)
                              }}
                              className="p-1.5 text-[var(--color-fg-muted)] transition-colors hover:text-[var(--color-fg)]"
                              title="Add reaction"
                              aria-label="Add reaction"
                            >
                              <AddReactionIcon size={15} />
                            </button>
                            <button
                              onClick={() => { setReplyingTo({ id: msg.id, username: msg.username, content: msg.content }); textareaRef.current?.focus() }}
                              className="p-1.5 transition-colors"
                              style={{ color: 'var(--color-fg-muted)' }}
                              onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-fg)')}
                              onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}
                              title="Reply">
                              <ReplyIcon size={15} />
                            </button>
                            {isOwn && !isBot && (
                              <button onClick={() => { setEditingId(msg.id); setEditContent(msg.content) }}
                                className="p-1.5 transition-colors"
                                style={{ color: 'var(--color-fg-muted)' }}
                                onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-fg)')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}
                                title="Edit">
                                <EditIcon size={15} />
                              </button>
                            )}
                            {(isOwn || canManageMessages) && (
                              <button onClick={() => handleDeleteMessage(msg.id)}
                                className="p-1.5 transition-colors"
                                style={{ color: 'var(--color-fg-muted)' }}
                                onMouseEnter={e => (e.currentTarget.style.color = '#f87171')}
                                onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}
                                title="Delete">
                                <TrashIcon size={15} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
                {reactionError && (
                  <div className="sticky bottom-2 z-20 mx-auto mt-3 w-fit max-w-sm rounded-lg border border-red-500/30 bg-red-950/90 px-3 py-2 text-center text-xs text-red-200 shadow-xl" role="alert">
                    {reactionError}
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input area */}
              <div className="px-2 sm:px-4 pb-3 sm:pb-6 flex-shrink-0">
                {commandNotice && (
                  <div className="mb-2 rounded-lg border border-green-500/25 bg-green-500/10 px-3 py-2 text-xs text-green-300" role="status">
                    {commandNotice}
                  </div>
                )}
                {showAIProviderPicker && (
                  <div className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 shadow-lg">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--color-fg)]">Choose an AI provider</p>
                        <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">Your message will be sent after you choose.</p>
                      </div>
                      <button
                        onClick={() => setShowAIProviderPicker(false)}
                        aria-label="Cancel AI provider selection"
                        className="text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] transition-colors"
                      >
                        ×
                      </button>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={() => void sendMessage('groq')}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-left hover:border-[var(--color-accent)] transition-colors"
                      >
                        <span className="block text-sm font-medium text-[var(--color-fg)]">Groq</span>
                        <span className="block text-[10px] text-[var(--color-fg-muted)]">Fast Llama models</span>
                      </button>
                      <button
                        onClick={() => void sendMessage('openrouter')}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-left hover:border-[var(--color-accent)] transition-colors"
                      >
                        <span className="block text-sm font-medium text-[var(--color-fg)]">OpenRouter</span>
                        <span className="block text-[10px] text-[var(--color-fg-muted)]">Free model router</span>
                      </button>
                    </div>
                  </div>
                )}
                {replyingTo && (
                  (() => {
                    const attachment = getReplyAttachment(replyingTo.content)
                    const preview = replyText(replyingTo.content).slice(0, 60)
                    return (
                      <div
                        className="mb-1 flex items-center gap-3 rounded-t-xl px-3 py-2 text-xs"
                        style={{ backgroundColor: 'var(--color-surface-2)', borderLeft: '3px solid var(--color-accent)' }}
                      >
                        {attachment ? (
                          attachment.type === 'video' ? (
                            <video src={attachment.url} className="size-10 shrink-0 rounded-lg bg-black object-cover shadow-sm" muted playsInline preload="metadata" />
                          ) : (
                            <img src={attachment.url} alt="" className="size-10 shrink-0 rounded-lg bg-black object-cover shadow-sm" />
                          )
                        ) : (
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-surface-3)] text-[var(--color-accent)]">
                            <ReplyIcon size={14} />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">Replying to</span>
                          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 font-semibold text-[var(--color-fg)]">{replyingTo.username}</span>
                            <span className="truncate text-[var(--color-fg-muted)]">
                              {preview || (attachment?.type === 'video' ? 'Video attachment' : attachment ? 'Image attachment' : 'Message')}
                            </span>
                          </span>
                        </span>
                        <button
                          onClick={() => setReplyingTo(null)}
                          className="flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--color-fg-muted)] transition-colors hover:bg-[var(--color-surface-3)] hover:text-[var(--color-fg)]"
                          aria-label="Cancel reply"
                        >
                          ×
                        </button>
                      </div>
                    )
                  })()
                )}
                {activeTimeout && new Date(activeTimeout.expires_at).getTime() > Date.now() && (
                  <div className="flex items-center gap-3 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3">
                    <LockIcon size={15} />
                    <div>
                      <p className="text-sm font-medium text-red-300">You are timed out</p>
                      <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">
                        You can send messages again {new Date(activeTimeout.expires_at).toLocaleString()}.
                      </p>
                    </div>
                  </div>
                )}
                {!canSendChannel && activeChannel.read_only && (
                  <div className="flex items-center gap-2 rounded-lg px-4 py-3" style={{ backgroundColor: 'var(--color-surface-3)' }}>
                    <LockIcon size={14} />
                    <span className="text-sm" style={{ color: 'var(--color-fg-muted)' }}>This channel is read-only. Type / to use a command.</span>
                  </div>
                )}
                {!canSendChannel && !activeChannel.read_only && (
                  <div className="flex items-center gap-2 rounded-lg px-4 py-3 bg-surface-3">
                    <LockIcon size={14} />
                    <span className="text-sm text-fg-muted">Your roles can view this channel, but cannot send messages here.</span>
                  </div>
                )}
                <div className="liquid-composer rounded-lg" style={{ backgroundColor: 'var(--color-surface-3)' }}>
                    {/* Media preview or error */}
                    {(attachPreview || attachError) && (
                      <div className="flex items-center gap-3 px-4 pt-3">
                        {attachPreview && (
                          <div className="relative flex-shrink-0">
                            {attachType === 'video'
                              ? <video src={attachPreview} className="h-20 w-28 rounded-lg bg-black object-cover" muted playsInline />
                              : <img src={attachPreview} alt="attachment preview" className="h-16 w-16 object-cover rounded-lg" />
                            }
                            {attachUploading && (
                              <div className="absolute inset-0 bg-black/50 rounded-lg flex items-center justify-center">
                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              </div>
                            )}
                            <button
                              onClick={cancelAttach}
                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center leading-none hover:bg-red-400"
                            >
                              ×
                            </button>
                          </div>
                        )}
                        {attachUploading && <p className="text-xs" style={{ color: 'var(--color-fg-muted)' }}>Uploading…</p>}
                        {attachError && (
                          <div className="flex items-center gap-2">
                            <p className="text-xs text-red-400">{attachError}</p>
                            <button onClick={cancelAttach} className="text-xs text-red-400 hover:text-red-300 underline">Dismiss</button>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-end gap-2 px-3 py-3">
                      <div className="relative mb-0.5 flex flex-shrink-0 items-center" onClick={event => event.stopPropagation()}>
                        <button
                          onClick={() => mediaInputRef.current?.click()}
                          disabled={!canSendChannel}
                          title="Attach image or video"
                          aria-label="Attach image or video"
                          className="flex-shrink-0 rounded p-1.5 transition-colors"
                          style={{ color: 'var(--color-fg-muted)' }}
                          onMouseEnter={e => (e.currentTarget.style.color = 'var(--color-fg)')}
                          onMouseLeave={e => (e.currentTarget.style.color = 'var(--color-fg-muted)')}
                        >
                          <ImageIcon size={18} />
                        </button>
                        <button
                          onClick={() => setEmojiPickerOpen(open => !open)}
                          title="Add emoji"
                          aria-label="Add emoji"
                          aria-expanded={emojiPickerOpen}
                          className="rounded p-1.5 text-lg leading-none text-[var(--color-fg-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
                        >
                          😊
                        </button>
                        {emojiPickerOpen && (
                          <div
                            className="absolute bottom-full left-0 z-50 mb-2 w-72 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-2xl"
                            role="dialog"
                            aria-label="Choose an emoji"
                          >
                            <div className="mb-2 flex items-center justify-between">
                              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Emojis</p>
                              <button onClick={() => setEmojiPickerOpen(false)} className="text-sm text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]" aria-label="Close emoji picker">×</button>
                            </div>
                            <div className="grid max-h-52 grid-cols-8 gap-1 overflow-y-auto">
                              {EMOJI_CHOICES.map(emoji => (
                                <button
                                  key={emoji}
                                  onClick={() => insertEmoji(emoji)}
                                  className="flex aspect-square items-center justify-center rounded-lg text-xl transition-colors hover:bg-[var(--color-surface-2)]"
                                  aria-label={`Insert ${emoji}`}
                                >
                                  {emoji}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="relative flex-1">
                        {/* Slash command dropdown */}
                        {slashSuggestions.length > 0 && (
                          <div className="absolute bottom-full left-0 z-50 mb-2 w-full min-w-72 max-w-md overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] py-1 shadow-2xl">
                            <div className="border-b border-[var(--color-border)] px-3 py-2">
                              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Commands</p>
                              <p className="mt-0.5 text-[10px] text-[var(--color-fg-dim)]">Works from any text channel</p>
                            </div>
                            {slashSuggestions.map((command, index) => (
                              <button
                                key={command.name}
                                onMouseDown={event => {
                                  event.preventDefault()
                                  insertSlashCommand(command.name)
                                }}
                                onMouseEnter={() => setSlashIndex(index)}
                                className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors"
                                style={{
                                  backgroundColor: index === slashIndex ? 'var(--color-accent)' : 'transparent',
                                  color: index === slashIndex ? '#fff' : 'var(--color-fg)',
                                }}
                              >
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-black/15 font-mono text-base font-bold">/</span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-2">
                                    <span className="font-mono text-sm font-semibold">/{command.name}</span>
                                    {command.ownerOnly && (
                                      <span className="rounded bg-yellow-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-yellow-200">
                                        {command.adminAllowed ? 'Staff' : 'Owner'}
                                      </span>
                                    )}
                                  </span>
                                  <span className="block truncate text-[11px] opacity-75">{command.description}</span>
                                  <span className="block truncate font-mono text-[10px] opacity-55">{command.usage}</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {/* Mention dropdown */}
                        {mentionSuggestions.length > 0 && (
                          <div
                            className="absolute bottom-full mb-2 left-0 w-56 rounded-xl shadow-2xl overflow-hidden z-50 py-1"
                            style={{ backgroundColor: 'var(--color-surface-2)', border: '1px solid var(--color-border)' }}
                          >
                            <p className="text-[10px] font-bold uppercase tracking-widest px-3 pt-1.5 pb-1" style={{ color: 'var(--color-fg-muted)' }}>
                              Members
                            </p>
                            {mentionSuggestions.map((u, idx) => {
                              const isEveryone = u === 'everyone'
                              const isSkoolAI = u === 'skoolai'
                              const onlineMember = onlineMembers.find(m => m.username === u)
                              const profileEntry = serverProfiles.find(p => p.username === u)
                              const uid = onlineMember?.userId ?? profileEntry?.userId ?? u
                              const avData = uid === currentProfile.userId
                                ? { color: currentProfile.avatarColor, emoji: currentProfile.avatarEmoji, url: currentProfile.avatarUrl }
                                : avatarCache[uid] || {}
                              const isOnline = !!onlineMember
                              const suggestionName = isEveryone
                                ? 'everyone'
                                : isSkoolAI
                                  ? 'SKOOL AI'
                                  : profileEntry?.displayName || u
                              return (
                                <button
                                  key={u}
                                  onMouseDown={(e) => { e.preventDefault(); insertMention(u) }}
                                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-left transition-colors"
                                  style={{
                                    backgroundColor: idx === mentionIndex ? 'var(--color-accent)' : 'transparent',
                                    color: idx === mentionIndex ? '#fff' : 'var(--color-fg)',
                                  }}
                                  onMouseEnter={() => setMentionIndex(idx)}
                                >
                                  {isEveryone
                                    ? <span className="w-[22px] h-[22px] rounded-full bg-orange-500/20 flex items-center justify-center text-xs">📣</span>
                                    : <Avatar userId={uid} username={u} avColor={avData.color} avEmoji={avData.emoji} avUrl={avData.url} size={22} />
                                  }
                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-1 truncate font-medium">
                                      {suggestionName}
                                      {profileEntry && <VerifiedBadge verified={profileEntry.isVerified} className="size-3.5" />}
                                    </span>
                                    {!isEveryone && !isSkoolAI && suggestionName !== u && (
                                      <span className="block truncate text-[10px] opacity-60">@{u}</span>
                                    )}
                                  </span>
                                  {!isEveryone && (
                                    <span className="text-[10px] opacity-60 flex items-center gap-1">
                                      {isOnline && <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />}
                                      {isOnline ? 'online' : 'offline'}
                                    </span>
                                  )}
                                  {isEveryone && <span className="ml-auto text-[10px] opacity-60">all</span>}
                                </button>
                              )
                            })}
                          </div>
                        )}
                        <textarea
                          ref={textareaRef}
                          defaultValue=""
                          onChange={handleInputChange}
                          onKeyDown={handleKeyDown}
                          placeholder={!canSendChannel
                            ? 'Type / to use a command'
                            : isSkoolAIChannel(activeChannel) ? 'Ask SKOOL AI anything…' : `Message #${activeChannel.name}`}
                          disabled={sending}
                          rows={1}
                          className="w-full bg-transparent text-sm resize-none outline-none max-h-36 leading-relaxed disabled:opacity-50"
                          style={{ color: 'var(--color-fg)' }}
                        />
                      </div>
                      <button
                        onClick={() => void sendMessage()}
                        disabled={
                          (!input.trim() && !attachUrl)
                          || sending
                          || attachUploading
                          || (
                            !canSendChannel
                            && !input.trim().startsWith('/')
                          )
                        }
                        className="flex-shrink-0 pb-0.5 transition-colors disabled:opacity-30"
                        style={{ color: 'var(--color-accent)' }}
                        onMouseEnter={e => { if (!e.currentTarget.disabled) (e.currentTarget as HTMLButtonElement).style.color = 'var(--color-fg)' }}
                        onMouseLeave={e => ((e.currentTarget as HTMLButtonElement).style.color = 'var(--color-accent)')}
                      >
                        <SendIcon />
                      </button>
                    </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--color-fg-muted)' }}>
              <p>Select a channel</p>
            </div>
          )}
        </div>
      </div>

      {/* ── Members sidebar ── */}
      {showMembers && activeView === 'chat' && (() => {
          const onlineIds = new Set(onlineMembers.map(m => m.userId))
          const bannedIds = new Set(serverProfiles.filter(profile => profile.isBanned).map(profile => profile.userId))

          // Banned and intentionally hidden accounts never appear in active member lists.
          const visibleOnline = onlineMembers.filter(m =>
            serverMemberIds.has(m.userId) && !isHiddenMember(m.userId, m.username) && !bannedIds.has(m.userId)
          )

          const visibleOffline = serverProfiles.filter(p =>
            !p.isBanned && !isHiddenMember(p.userId, p.username) && !onlineIds.has(p.userId)
          )

          const visibleBanned = serverProfiles.filter(profile =>
            profile.isBanned && !isHiddenMember(profile.userId, profile.username)
          )

          const MemberRow = ({
            userId,
            username,
            isOnline,
            isBanned = false,
          }: {
            userId: string
            username: string
            isOnline: boolean
            isBanned?: boolean
          }) => {
            const roleEntry = userId === currentProfile.userId
              ? currentProfile
              : serverProfiles.find(p => p.userId === userId)
            const av = userId === currentProfile.userId
              ? { color: currentProfile.avatarColor, emoji: currentProfile.avatarEmoji, url: currentProfile.avatarUrl }
              : {
                  color: roleEntry?.avatarColor || avatarCache[userId]?.color,
                  emoji: roleEntry?.avatarEmoji || avatarCache[userId]?.emoji,
                  url: roleEntry?.avatarUrl || avatarCache[userId]?.url,
                }
            const dn = userId === currentProfile.userId
              ? (currentProfile.displayName || username)
              : (roleEntry?.displayName || avatarCache[userId]?.displayName || username)
            const hasDisplay = dn !== username
            const isOwner = !!activeServer?.is_system && (roleEntry?.isOwner ?? false)
            const isServerOwner = activeServer?.owner_id === userId || (activeServer?.is_system && isOwner)
            const isAdmin = !!activeServer?.is_system && !isOwner && (roleEntry?.isAdmin ?? false)
            const nameColor = isBanned ? '#f87171' : isOwner ? '#facc15' : isAdmin ? '#f87171' : 'var(--color-fg)'
            return (
              <div
                className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer"
                style={{ opacity: isBanned ? 0.65 : isOnline ? 1 : 0.5 }}
                role="button"
                tabIndex={0}
                onClick={() => openUserProfile(userId, username)}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') openUserProfile(userId, username) }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface-2)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <div className="relative flex-shrink-0">
                  <Avatar userId={userId} username={username} avColor={av.color} avEmoji={av.emoji} avUrl={av.url} size={32} />
                  <div
                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full"
                    style={{
                      backgroundColor: isBanned ? '#ef4444' : isOnline ? '#22c55e' : 'var(--color-surface-3)',
                      border: '2px solid var(--color-surface)',
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="min-w-0 truncate text-sm font-medium leading-tight" style={{ color: nameColor }}>
                      {dn}
                      {isServerOwner && <span className="ml-1" title="Server Owner" aria-label="Server Owner">👑</span>}
                      {userId === currentProfile.userId && <span className="text-[10px] ml-1" style={{ color: 'var(--color-fg-muted)' }}>(you)</span>}
                    </p>
                    <ServerTagBadge tag={roleEntry?.serverTag} color={roleEntry?.serverTagColor} title={roleEntry?.serverTagServerName} />
                  </div>
                  <p className="text-[10px] leading-tight font-mono truncate" style={{ color: 'var(--color-fg-dim)' }}>
                    {isBanned ? 'banned' : hasDisplay ? `@${username}` : isOnline ? 'online' : 'offline'}
                  </p>
                </div>
              </div>
            )
          }

          return (
            <aside
              className="chat-members-sidebar fixed inset-y-0 right-0 z-50 w-[min(19rem,86vw)] flex-shrink-0 flex flex-col border-l !overflow-y-auto lg:relative lg:inset-auto lg:z-auto lg:w-56"
              style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
            >
              {visibleOnline.length > 0 && (
                <>
                  <div className="px-3 pt-4 pb-1">
                    <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--color-fg-muted)' }}>
                      Online — {visibleOnline.length}
                    </p>
                  </div>
                  <div className="flex flex-col gap-0.5 px-2">
                    {visibleOnline.map(m => <MemberRow key={m.userId} userId={m.userId} username={m.username} isOnline={true} />)}
                  </div>
                </>
              )}

              {visibleOffline.length > 0 && (
                <>
                  <div className={`px-3 pb-1 ${visibleOnline.length > 0 ? 'mt-4' : 'mt-4'} pt-0`}>
                    <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--color-fg-muted)' }}>
                      Offline — {visibleOffline.length}
                    </p>
                  </div>
                  <div className="flex flex-col gap-0.5 px-2 pb-4">
                    {visibleOffline.map(p => <MemberRow key={p.userId} userId={p.userId} username={p.username} isOnline={false} />)}
                  </div>
                </>
              )}

              {visibleBanned.length > 0 && (
                <>
                  <div className="mt-4 border-t border-[var(--color-border)] px-3 pb-1 pt-3">
                    <p className="text-[11px] font-bold uppercase tracking-widest text-red-400">
                      Banned — {visibleBanned.length}
                    </p>
                  </div>
                  <div className="flex flex-col gap-0.5 px-2 pb-4">
                    {visibleBanned.map(profile => (
                      <MemberRow
                        key={profile.userId}
                        userId={profile.userId}
                        username={profile.username}
                        isOnline={onlineIds.has(profile.userId)}
                        isBanned
                      />
                    ))}
                  </div>
                </>
              )}

            </aside>
          )
      })()}
    </div>
  )
}
