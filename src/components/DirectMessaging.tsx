import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type AppNotification, type DirectConversationPreference, type DirectConversationSummary, type DirectMessage, type Friendship, type GroupConversationSummary, type GroupDirectMessage } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { PublicProfile } from './UserProfileCard'

export function BellIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg className="size-5" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  )
}

export function DirectMessagesSidebar({ profiles, currentUserId, activeConversationId, chatOpen, onSelect, onStart, onlineUserIds, activeGroupId, onSelectGroup }: {
  profiles: PublicProfile[]
  currentUserId: string
  activeConversationId?: string
  chatOpen: boolean
  onSelect: (conversation: DirectConversationSummary) => void
  onStart: (profile: PublicProfile) => void
  onlineUserIds?: Set<string>
  activeGroupId?: string
  onSelectGroup?: (conversation: GroupConversationSummary) => void
}) {
  const [conversations, setConversations] = useState<DirectConversationSummary[]>([])
  const [groups, setGroups] = useState<GroupConversationSummary[]>([])
  const [friendships, setFriendships] = useState<Friendship[]>([])
  const [tab, setTab] = useState<'messages' | 'friends'>('messages')
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupMembers, setGroupMembers] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const loadRequestRef = useRef(0)
  const refreshTimerRef = useRef<number | null>(null)

  const load = useCallback(async () => {
    const request = ++loadRequestRef.current
    try {
      const [next, nextGroups, nextFriendships] = await Promise.all([
        api.getDirectConversations(),
        api.getGroupConversations(),
        api.getFriendships(),
      ])
      if (request === loadRequestRef.current) {
        setConversations(next)
        setGroups(nextGroups)
        setFriendships(nextFriendships)
      }
    } catch {
      // Keep the current list during transient realtime/network failures.
    }
  }, [])

  useEffect(() => {
    void load()
    const scheduleLoad = () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => void load(), 100)
    }
    const channel = supabase.channel(`direct-conversation-list:${currentUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages' }, scheduleLoad)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_direct_messages' }, scheduleLoad)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, scheduleLoad)
      .subscribe()
    return () => {
      loadRequestRef.current += 1
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
      void supabase.removeChannel(channel)
    }
  }, [currentUserId, load])

  const normalizedSearch = search.trim().toLowerCase()
  const results = normalizedSearch
    ? profiles
        .filter(profile => !profile.isBot && profile.userId !== currentUserId)
        .filter(profile =>
          profile.username.toLowerCase().includes(normalizedSearch)
          || (profile.displayName || '').toLowerCase().includes(normalizedSearch)
        )
        .slice(0, 12)
    : []
  const profileById = new Map(profiles.map(profile => [profile.userId, profile]))
  const acceptedFriends = friendships.filter(friendship => friendship.status === 'accepted')
  const incomingRequests = friendships.filter(friendship =>
    friendship.status === 'pending' && friendship.addresseeId === currentUserId
  )
  const outgoingIds = new Set(friendships.map(friendship =>
    friendship.requesterId === currentUserId ? friendship.addresseeId : friendship.requesterId
  ))

  const createGroup = async () => {
    setError('')
    try {
      const id = await api.createGroupConversation(groupName, [...groupMembers])
      setGroupOpen(false)
      setGroupName('')
      setGroupMembers(new Set())
      await load()
      const group = (await api.getGroupConversations()).find(item => item.id === id)
      if (group) onSelectGroup?.(group)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the group.')
    }
  }

  return (
    <aside className={`${chatOpen ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-r border-border bg-surface lg:w-72`}>
      <div className="border-b border-border p-3">
        <button onClick={() => setSearchOpen(true)} className="w-full rounded-lg bg-surface-2 px-3 py-2.5 text-left text-sm text-fg-muted hover:text-fg">
          Find or start a conversation
        </button>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-bg p-1">
          {(['messages', 'friends'] as const).map(item => (
            <button key={item} onClick={() => setTab(item)} className={`rounded-md px-2 py-1.5 text-xs font-semibold capitalize ${tab === item ? 'bg-surface-3 text-fg' : 'text-fg-muted'}`}>{item}</button>
          ))}
        </div>
      </div>
      {tab === 'messages' ? <>
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Messages</p>
          <div className="flex gap-2">
            <button onClick={() => setGroupOpen(true)} className="text-xs font-semibold text-fg-muted hover:text-fg" aria-label="Create group">Group</button>
            <button onClick={() => setSearchOpen(true)} className="text-lg leading-none text-fg-muted hover:text-fg" aria-label="Start a conversation">+</button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {!conversations.length && !groups.length && <p className="px-3 py-6 text-center text-xs text-fg-dim">Your conversations will appear here.</p>}
          {groups.map(group => (
            <button key={group.id} onClick={() => onSelectGroup?.(group)} className={`mb-0.5 flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left ${activeGroupId === group.id ? 'bg-surface-3 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/20 text-sm font-bold text-accent">G</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{group.name}</span><span className="block truncate text-[11px] text-fg-dim">{group.memberIds.length} members · {group.lastMessage}</span></span>
            </button>
          ))}
          {conversations.map(conversation => (
          <button
            key={conversation.conversationId}
            onClick={() => onSelect(conversation)}
            className={`mb-0.5 flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left ${
              activeConversationId === conversation.conversationId ? 'bg-surface-3 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
            }`}
          >
            <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-semibold text-white" style={{ backgroundColor: conversation.avatarColor || undefined }}>
              {conversation.avatarUrl
                ? <img src={conversation.avatarUrl} alt="" loading="lazy" className="size-full object-cover" />
                : conversation.avatarEmoji || conversation.username.slice(0, 2).toUpperCase()}
            </span>
            <span className={`-ml-5 mt-7 size-2.5 shrink-0 rounded-full border-2 border-surface ${onlineUserIds?.has(conversation.otherUserId) ? 'bg-green-500' : 'bg-fg-dim'}`} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{conversation.displayName}</span>
              <span className="block truncate text-[11px] text-fg-dim">{conversation.lastMessage}</span>
            </span>
            {conversation.unreadCount > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold leading-5 text-white">{conversation.unreadCount}</span>}
          </button>
          ))}
        </div>
      </> : <>
        <div className="flex items-center justify-between px-4 pb-2 pt-4"><p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Friends</p><button onClick={() => setSearchOpen(true)} className="text-xs font-semibold text-accent">Add</button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {incomingRequests.map(friendship => {
            const friend = profileById.get(friendship.requesterId)
            if (!friend) return null
            return <div key={friend.userId} className="mb-2 rounded-xl border border-accent/30 bg-accent/10 p-3"><p className="truncate text-sm font-semibold text-fg">{friend.displayName || friend.username}</p><p className="text-[11px] text-fg-muted">@{friend.username} sent a request</p><div className="mt-2 flex gap-2"><button onClick={() => void api.acceptFriendRequest(friend.userId).then(load).catch(cause => setError(cause.message))} className="rounded-md bg-accent px-3 py-1 text-xs font-semibold text-white">Accept</button><button onClick={() => void api.removeFriendship(friendship.requesterId, friendship.addresseeId).then(load)} className="rounded-md bg-surface-3 px-3 py-1 text-xs text-fg-muted">Dismiss</button></div></div>
          })}
          {!acceptedFriends.length && !incomingRequests.length && <p className="px-3 py-6 text-center text-xs text-fg-dim">Add friends to see who is available.</p>}
          {acceptedFriends.map(friendship => {
            const friendId = friendship.requesterId === currentUserId ? friendship.addresseeId : friendship.requesterId
            const friend = profileById.get(friendId)
            if (!friend) return null
            const online = onlineUserIds?.has(friendId)
            return <div key={friendId} className="mb-1 flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-surface-2"><span className="relative flex size-9 items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-bold text-white">{friend.avatarUrl ? <img src={friend.avatarUrl} alt="" className="size-full object-cover" /> : friend.avatarEmoji || friend.username.slice(0, 2).toUpperCase()}<span className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-surface ${online ? 'bg-green-500' : 'bg-fg-dim'}`} /></span><button onClick={() => onStart(friend)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium text-fg">{friend.displayName || friend.username}</span><span className="text-[11px] text-fg-muted">{online ? 'Online' : 'Offline'}</span></button><button onClick={() => void api.removeFriendship(friendship.requesterId, friendship.addresseeId).then(load)} className="text-xs text-fg-dim hover:text-red-400" title="Remove friend">×</button></div>
          })}
        </div>
      </>}

      {searchOpen && (
        <div className="fixed inset-0 z-[130] flex items-start justify-center bg-black/70 p-4 pt-[10vh]" onClick={() => setSearchOpen(false)}>
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-surface shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="border-b border-border p-3">
              <input
                autoFocus
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search people"
                className="w-full rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent"
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {!normalizedSearch && <p className="p-6 text-center text-sm text-fg-muted">Type a name or username.</p>}
              {normalizedSearch && !results.length && <p className="p-6 text-center text-sm text-fg-muted">No users found.</p>}
              {results.map(profile => (
                <div
                  key={profile.userId}
                  role={tab === 'messages' ? 'button' : undefined}
                  tabIndex={tab === 'messages' ? 0 : undefined}
                  onClick={() => { if (tab === 'messages') { onStart(profile); setSearchOpen(false); setSearch('') } }}
                  onKeyDown={event => {
                    if (tab === 'messages' && (event.key === 'Enter' || event.key === ' ')) {
                      onStart(profile)
                      setSearchOpen(false)
                      setSearch('')
                    }
                  }}
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-surface-2"
                >
                  <span className="flex size-9 items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-semibold text-white">
                    {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" className="size-full object-cover" /> : profile.avatarEmoji || profile.username.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-fg">{profile.displayName || profile.username}</span>
                    <span className="block truncate text-xs text-fg-muted">@{profile.username}</span>
                  </span>
                  {tab === 'friends' && !outgoingIds.has(profile.userId) && <button onClick={event => { event.stopPropagation(); void api.sendFriendRequest(profile.userId).then(load).catch(cause => setError(cause.message)) }} className="ml-auto rounded-md bg-accent px-2 py-1 text-[10px] font-semibold text-white">Add friend</button>}
                  {tab === 'friends' && outgoingIds.has(profile.userId) && <span className="ml-auto text-[10px] text-fg-dim">Added</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {groupOpen && (
        <div className="fixed inset-0 z-[130] flex items-start justify-center bg-black/70 p-4 pt-[8vh]" onClick={() => setGroupOpen(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-4 shadow-2xl" onClick={event => event.stopPropagation()}>
            <h2 className="text-lg font-semibold text-fg">New group conversation</h2>
            <p className="mt-1 text-xs text-fg-muted">Choose 2–9 people. Friends are shown first.</p>
            <input autoFocus value={groupName} onChange={event => setGroupName(event.target.value)} maxLength={60} placeholder="Group name" className="mt-4 w-full rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-fg outline-none focus:border-accent" />
            <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-border p-2">
              {profiles.filter(profile => !profile.isBot && profile.userId !== currentUserId).sort((a, b) => Number(outgoingIds.has(b.userId)) - Number(outgoingIds.has(a.userId))).map(profile => (
                <label key={profile.userId} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
                  <input type="checkbox" checked={groupMembers.has(profile.userId)} disabled={!groupMembers.has(profile.userId) && groupMembers.size >= 9} onChange={() => setGroupMembers(current => { const next = new Set(current); next.has(profile.userId) ? next.delete(profile.userId) : next.add(profile.userId); return next })} className="accent-accent" />
                  <span className="min-w-0"><span className="block truncate text-sm text-fg">{profile.displayName || profile.username}</span><span className="block text-[11px] text-fg-muted">@{profile.username}</span></span>
                </label>
              ))}
            </div>
            {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
            <div className="mt-4 flex justify-end gap-2"><button onClick={() => setGroupOpen(false)} className="rounded-lg px-4 py-2 text-sm text-fg-muted">Cancel</button><button disabled={!groupName.trim() || groupMembers.size < 2} onClick={() => void createGroup()} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Create group</button></div>
          </div>
        </div>
      )}
      {error && !groupOpen && <p className="border-t border-border px-3 py-2 text-xs text-red-400">{error}</p>}
    </aside>
  )
}

export function GroupDirectMessagePanel({ conversation, currentUserId, profiles, onClose }: {
  conversation: GroupConversationSummary
  currentUserId: string
  profiles: PublicProfile[]
  onClose: () => void
}) {
  const [messages, setMessages] = useState<GroupDirectMessage[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const profileById = new Map(profiles.map(profile => [profile.userId, profile]))

  useEffect(() => {
    let active = true
    api.getGroupDirectMessages(conversation.id)
      .then(items => { if (active) setMessages(items) })
      .catch(cause => { if (active) setError(cause.message) })
    const channel = supabase.channel(`group-direct-messages:${conversation.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_direct_messages', filter: `conversation_id=eq.${conversation.id}` }, payload => {
        const message = payload.new as GroupDirectMessage
        setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message])
      })
      .subscribe()
    return () => { active = false; void supabase.removeChannel(channel) }
  }, [conversation.id])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length])

  const send = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!text.trim() || sending) return
    setSending(true)
    try {
      const message = await api.sendGroupDirectMessage(conversation.id, text)
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message])
      setText('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send this message.')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="flex size-full min-w-0 flex-col bg-bg" aria-label={`Group messages in ${conversation.name}`}>
      <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-4">
        <button onClick={onClose} className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to messages">←</button>
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent/20 text-sm font-bold text-accent">G</span>
        <div className="min-w-0"><p className="truncate text-sm font-semibold text-fg">{conversation.name}</p><p className="text-xs text-fg-muted">{conversation.memberIds.length} members</p></div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto flex max-w-3xl flex-col">
          {!messages.length && <p className="py-12 text-center text-sm text-fg-muted">Start the group conversation.</p>}
          {messages.map(message => {
            const sender = profileById.get(message.sender_id)
            const mine = message.sender_id === currentUserId
            const name = mine ? 'You' : sender?.displayName || sender?.username || 'Unknown user'
            return <div key={message.id} className="flex gap-3 rounded-xl px-3 py-2 hover:bg-surface/50"><span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-bold text-white">{sender?.avatarUrl ? <img src={sender.avatarUrl} alt="" className="size-full object-cover" /> : sender?.avatarEmoji || name.slice(0, 2).toUpperCase()}</span><div className="min-w-0 flex-1"><div className="flex items-baseline gap-2"><span className="text-sm font-semibold text-fg">{name}</span><span className="text-[10px] text-fg-dim">{new Date(message.created_at).toLocaleString()}</span></div><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">{message.content}</p></div></div>
          })}
          <div ref={endRef} />
        </div>
      </main>
      <form onSubmit={send} className="border-t border-border bg-surface p-3"><div className="mx-auto flex max-w-2xl items-end gap-2 rounded-2xl border border-border bg-surface-2 p-2"><textarea value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} rows={1} maxLength={4000} placeholder={`Message ${conversation.name}`} className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg outline-none" /><button disabled={!text.trim() || sending} className="flex size-9 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40">↑</button></div>{error && <p className="mx-auto mt-2 max-w-2xl text-xs text-red-400">{error}</p>}</form>
    </section>
  )
}

const DM_EMOJIS = ['😀', '😂', '🥰', '😍', '😭', '😎', '🤔', '😴', '🥳', '🔥', '❤️', '💖', '👍', '👏', '🙏', '✨', '🎉', '💀', '👀', '💯']

const WALLPAPERS = [
  { id: 'space-1', name: 'Star field', url: 'https://images.unsplash.com/photo-1566345984367-fa2ba5cedc17?auto=format&fit=crop&w=1600&q=80' },
  { id: 'space-2', name: 'Blue galaxy', url: 'https://images.unsplash.com/photo-1464802686167-b939a6910659?auto=format&fit=crop&w=1600&q=80' },
  { id: 'space-3', name: 'Canyon stars', url: 'https://images.unsplash.com/photo-1548983965-416c1920352e?auto=format&fit=crop&w=1600&q=80' },
  { id: 'space-4', name: 'Deep galaxy', url: 'https://images.unsplash.com/photo-1502134249126-9f3755a50d78?auto=format&fit=crop&w=1600&q=80' },
  { id: 'space-5', name: 'Cosmic spiral', url: 'https://images.unsplash.com/photo-1677357623576-7c8aab08da22?auto=format&fit=crop&w=1600&q=80' },
  { id: 'city-1', name: 'Night skyline', url: 'https://images.unsplash.com/photo-1664353655151-9d94a9170eb0?auto=format&fit=crop&w=1600&q=80' },
  { id: 'city-2', name: 'Moon city', url: 'https://images.unsplash.com/photo-1599939571322-792a326991f2?auto=format&fit=crop&w=1600&q=80' },
  { id: 'city-3', name: 'Harbor lights', url: 'https://images.unsplash.com/photo-1715486079924-e1acbb9be474?auto=format&fit=crop&w=1600&q=80' },
  { id: 'city-4', name: 'Rooftop night', url: 'https://images.unsplash.com/photo-1734375250932-663852314964?auto=format&fit=crop&w=1600&q=80' },
  { id: 'city-5', name: 'Waterfront city', url: 'https://images.unsplash.com/photo-1611323340350-bdcc0e6cfae5?auto=format&fit=crop&w=1600&q=80' },
  { id: 'nature-1', name: 'Green ridge', url: 'https://images.unsplash.com/photo-1615729947596-a598e5de0ab3?auto=format&fit=crop&w=1600&q=80' },
  { id: 'nature-2', name: 'Alpine green', url: 'https://images.unsplash.com/photo-1612441804231-77a36b284856?auto=format&fit=crop&w=1600&q=80' },
  { id: 'nature-3', name: 'Orange ridges', url: 'https://images.unsplash.com/photo-1604223190546-a43e4c7f29d7?auto=format&fit=crop&w=1600&q=80' },
  { id: 'nature-4', name: 'Purple mountains', url: 'https://images.unsplash.com/photo-1466854076813-4aa9ac0fc347?auto=format&fit=crop&w=1600&q=80' },
  { id: 'nature-5', name: 'Mountain aerial', url: 'https://images.unsplash.com/photo-1531496080470-6e895c9af2ad?auto=format&fit=crop&w=1600&q=80' },
]

const DEFAULT_PREFERENCE: DirectConversationPreference = {
  themeMode: 'default',
  accentColor: '#B3241F',
  wallpaperId: null,
}

function wallpaperThumbnail(url: string) {
  return url.replace('w=1600&q=80', 'w=240&q=60')
}

export function DirectMessagePanel({ conversationId, currentUserId, otherProfile, onClose }: {
  conversationId: string
  currentUserId: string
  otherProfile: PublicProfile
  onClose: () => void
}) {
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const [preference, setPreference] = useState<DirectConversationPreference>(DEFAULT_PREFERENCE)
  const endRef = useRef<HTMLDivElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    let active = true
    setMessages([])
    setError('')
    setEmojiOpen(false)
    setThemeOpen(false)
    setPreference(DEFAULT_PREFERENCE)

    void api.getDirectMessages(conversationId)
      .then(next => {
        if (!active) return
        setMessages(current => {
          const merged = new Map([...next, ...current].map(message => [message.id, message]))
          return [...merged.values()].sort((first, second) => Date.parse(first.created_at) - Date.parse(second.created_at))
        })
        void Promise.all([
          api.markDirectConversationRead(conversationId),
          api.markDirectNotificationsRead(conversationId),
        ]).catch(() => {})
      })
      .catch(error => { if (active) setError(error.message) })
    void api.getDirectConversationPreference(conversationId)
      .then(next => { if (active) setPreference(next) })
      .catch(() => {})

    const channel = supabase.channel(`direct-messages:${conversationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `conversation_id=eq.${conversationId}` }, payload => {
        const message = payload.new as DirectMessage
        setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message])
        if (message.sender_id !== currentUserId) {
          void Promise.all([
            api.markDirectConversationRead(conversationId),
            api.markDirectNotificationsRead(conversationId),
          ]).catch(() => {})
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `conversation_id=eq.${conversationId}` }, payload => {
        const message = payload.new as DirectMessage
        setMessages(current => current.map(item => item.id === message.id ? message : item))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'direct_messages', filter: `conversation_id=eq.${conversationId}` }, payload => {
        const removed = payload.old as Pick<DirectMessage, 'id'>
        setMessages(current => current.filter(item => item.id !== removed.id))
      })
      .subscribe()
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [conversationId, currentUserId])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [conversationId, messages.length])

  const send = async (event: React.FormEvent) => {
    event.preventDefault()
    const content = text.trim()
    if (!content || sending) return
    setSending(true)
    setError('')
    try {
      const message = await api.sendDirectMessage(conversationId, content)
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message])
      setText('')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not send this message.')
    } finally {
      setSending(false)
    }
  }

  const sendPhoto = async (file: File | null) => {
    if (!file || uploading) return
    setUploading(true)
    setError('')
    let url = ''
    try {
      url = await api.uploadDirectMessageImage(file)
      const message = await api.sendDirectMessage(conversationId, '', { url, type: 'image' })
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message])
    } catch (error) {
      if (url) await api.deleteUploadedMessageMedia(url)
      setError(error instanceof Error ? error.message : 'Could not send this photo.')
    } finally {
      setUploading(false)
      if (photoInputRef.current) photoInputRef.current.value = ''
    }
  }

  const savePreference = async (next: DirectConversationPreference) => {
    setPreference(next)
    try {
      await api.saveDirectConversationPreference(conversationId, next)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this theme.')
    }
  }

  const wallpaper = WALLPAPERS.find(item => item.id === preference.wallpaperId)
  const themedBackground = preference.themeMode !== 'default'
  const messageBackground = preference.themeMode === 'wallpaper' && wallpaper
    ? {
        backgroundImage: `linear-gradient(rgba(8, 10, 14, .68), rgba(8, 10, 14, .82)), url("${wallpaper.url}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : preference.themeMode === 'dynamic'
      ? { background: `linear-gradient(145deg, ${preference.accentColor}35, var(--color-bg) 52%, ${preference.accentColor}20)` }
      : undefined

  return (
    <section
      className="flex size-full min-w-0 flex-col bg-bg"
      aria-label={`Messages with ${otherProfile.username}`}
      onTouchStart={event => {
        const touch = event.touches[0]
        swipeStartRef.current = touch.clientX <= 32 ? { x: touch.clientX, y: touch.clientY } : null
      }}
      onTouchEnd={event => {
        const start = swipeStartRef.current
        swipeStartRef.current = null
        if (!start) return
        const touch = event.changedTouches[0]
        const distanceX = touch.clientX - start.x
        const distanceY = Math.abs(touch.clientY - start.y)
        if (distanceX > 90 && distanceX > distanceY * 1.5) onClose()
      }}
    >
      <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-4">
        <button onClick={onClose} className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to channel">←</button>
        <div className="flex size-9 items-center justify-center overflow-hidden rounded-full bg-accent text-sm font-semibold text-white">
          {otherProfile.avatarUrl
            ? <img src={otherProfile.avatarUrl} alt="" className="size-full object-cover" />
            : otherProfile.avatarEmoji || otherProfile.username.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-fg">{otherProfile.displayName || otherProfile.username}</p>
          <p className="truncate text-xs text-fg-muted">@{otherProfile.username}</p>
        </div>
        <div className="flex-1" />
        <button onClick={() => setThemeOpen(current => !current)} className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-fg-muted hover:bg-surface-2 hover:text-fg">
          Themes
        </button>
      </header>
      {themeOpen && (
        <div className="max-h-72 overflow-y-auto border-b border-border bg-surface p-4">
          <div className="mx-auto max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <button onClick={() => void savePreference(DEFAULT_PREFERENCE)} className={`rounded-lg border px-3 py-2 text-xs ${preference.themeMode === 'default' ? 'border-accent bg-accent/15 text-fg' : 'border-border text-fg-muted'}`}>Default</button>
              <label className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${preference.themeMode === 'dynamic' ? 'border-accent bg-accent/15 text-fg' : 'border-border text-fg-muted'}`}>
                Dynamic color
                <input
                  type="color"
                  value={preference.accentColor}
                  onChange={event => void savePreference({ themeMode: 'dynamic', accentColor: event.target.value, wallpaperId: null })}
                  className="size-7 rounded border-0 bg-transparent"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {WALLPAPERS.map(item => (
                <button
                  key={item.id}
                  onClick={() => void savePreference({ ...preference, themeMode: 'wallpaper', wallpaperId: item.id })}
                  className={`group relative aspect-video overflow-hidden rounded-lg border ${preference.wallpaperId === item.id ? 'border-accent ring-1 ring-accent' : 'border-border'}`}
                  title={item.name}
                >
                  <img src={wallpaperThumbnail(item.url)} alt={item.name} loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-1 text-[9px] text-white">{item.name}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[10px] text-fg-dim">Wallpaper photography from Unsplash.</p>
          </div>
        </div>
      )}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5" style={messageBackground}>
        <div className="mx-auto flex max-w-3xl flex-col py-3">
          {!messages.length && <p className="py-12 text-center text-sm text-fg-muted">Start a private conversation with @{otherProfile.username}.</p>}
          {messages.map((message, index) => {
            const mine = message.sender_id === currentUserId
            const previous = messages[index - 1]
            const next = messages[index + 1]
            const grouped = !!previous
              && previous.sender_id === message.sender_id
              && new Date(message.created_at).getTime() - new Date(previous.created_at).getTime() < 5 * 60 * 1000
            const lastMineInGroup = mine && (!next || next.sender_id !== currentUserId)
            const senderName = mine ? 'You' : otherProfile.displayName || otherProfile.username
            const sentTime = new Date(message.created_at)
            return (
              <div key={message.id} className={`group relative flex min-h-6 px-4 hover:bg-black/10 ${grouped ? 'py-0.5' : 'mt-3 pt-1 pb-0.5'}`}>
                {grouped ? (
                  <span className={`w-12 shrink-0 pt-1 text-right text-[9px] opacity-0 transition-opacity group-hover:opacity-100 ${themedBackground ? 'text-white/45' : 'text-fg-dim'}`}>
                    {sentTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </span>
                ) : (
                  <div className="mr-3 mt-0.5 flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-semibold text-white">
                    {!mine && otherProfile.avatarUrl
                      ? <img src={otherProfile.avatarUrl} alt="" className="size-full object-cover" />
                      : mine ? 'YOU' : otherProfile.avatarEmoji || otherProfile.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className={`min-w-0 flex-1 ${grouped ? 'pl-3' : ''}`}>
                  {!grouped && (
                    <div className="mb-0.5 flex items-baseline gap-2">
                      <span className={`text-sm font-semibold ${themedBackground ? 'text-white' : 'text-fg'}`}>{senderName}</span>
                      <span className={`text-[10px] ${themedBackground ? 'text-white/50' : 'text-fg-dim'}`}>
                        {sentTime.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      </span>
                    </div>
                  )}
                  {message.media_url && <img src={message.media_url} alt="Direct message attachment" loading="lazy" className="mb-1 max-h-96 max-w-full rounded-lg object-contain" />}
                  {message.content && <p className={`whitespace-pre-wrap break-words text-sm leading-relaxed ${themedBackground ? 'text-white/90' : 'text-fg'}`}>{message.content}</p>}
                  {lastMineInGroup && (
                    <span className={`mt-0.5 block text-[10px] ${themedBackground ? 'text-white/45' : 'text-fg-dim'}`}>
                      {message.read_at ? `Read ${new Date(message.read_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Delivered'}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
          <div ref={endRef} />
        </div>
      </main>
      <form onSubmit={send} className="border-t border-border bg-surface p-3">
        {emojiOpen && (
          <div className="mx-auto mb-2 flex max-w-2xl flex-wrap gap-1 rounded-xl border border-border bg-surface-2 p-2">
            {DM_EMOJIS.map(emoji => <button key={emoji} type="button" onClick={() => { setText(current => current + emoji); setEmojiOpen(false) }} className="rounded p-1.5 text-xl hover:bg-surface-3">{emoji}</button>)}
          </div>
        )}
        <div className="mx-auto flex max-w-2xl items-end gap-2 rounded-2xl border border-border bg-surface-2 p-2">
          <button type="button" onClick={() => setEmojiOpen(current => !current)} className="flex size-9 items-center justify-center rounded-full text-xl text-fg-muted hover:bg-surface-3" aria-label="Add emoji">☺</button>
          <button type="button" onClick={() => photoInputRef.current?.click()} disabled={uploading} className="flex size-9 items-center justify-center rounded-full text-fg-muted hover:bg-surface-3 disabled:opacity-40" aria-label="Send photo">
            {uploading ? '…' : '＋'}
          </button>
          <input ref={photoInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={event => void sendPhoto(event.target.files?.[0] || null)} />
          <textarea
            value={text}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Message..."
            className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg outline-none placeholder:text-fg-dim"
          />
          <button disabled={!text.trim() || sending} className="flex size-9 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40" aria-label="Send message">↑</button>
        </div>
        {error && <p className="mx-auto mt-2 max-w-2xl text-xs text-red-400">{error}</p>}
      </form>
    </section>
  )
}

export function NotificationsPanel({ notifications, onClose, onRead, onOpen }: {
  notifications: AppNotification[]
  onClose: () => void
  onRead: (notification: AppNotification) => void
  onOpen: (notification: AppNotification) => void
}) {
  return (
    <div className="fixed inset-0 z-[115] bg-black/60" onClick={onClose}>
      <aside className="absolute bottom-0 right-0 top-0 flex w-full max-w-md flex-col border-l border-border bg-surface shadow-2xl" onClick={event => event.stopPropagation()}>
        <header className="flex h-14 items-center justify-between border-b border-border px-4">
          <div>
            <p className="font-semibold text-fg">Notifications</p>
            <p className="text-xs text-fg-muted">Mentions and direct messages only</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close notifications">×</button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!notifications.length && <p className="py-16 text-center text-sm text-fg-muted">You’re all caught up.</p>}
          {notifications.map(notification => (
            <button
              key={notification.id}
              onClick={() => { onRead(notification); onOpen(notification) }}
              className={`mb-2 w-full rounded-xl border p-3 text-left transition-colors ${
                notification.read_at ? 'border-border bg-bg/30' : 'border-accent/35 bg-accent/10'
              }`}
            >
              <div className="flex items-start gap-3">
                <span className={`mt-1 size-2 shrink-0 rounded-full ${notification.read_at ? 'bg-transparent' : 'bg-accent'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-fg">
                    <strong>@{notification.actor_username}</strong>{' '}
                    {notification.kind === 'direct_message' ? 'sent you a message' : 'mentioned you in SKOOLchat'}
                  </span>
                  <span className="mt-1 block text-[10px] text-fg-dim">{new Date(notification.created_at).toLocaleString()}</span>
                </span>
              </div>
            </button>
          ))}
        </div>
      </aside>
    </div>
  )
}
