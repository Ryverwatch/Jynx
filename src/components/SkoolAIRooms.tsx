import { useCallback, useEffect, useRef, useState } from 'react'
import type { Profile } from '../App'
import { api, type AIRoom, type AIRoomMessage } from '../lib/api'
import { getSkoolAIResponse, type AIProvider } from '../lib/bot'
import { supabase } from '../lib/supabase'

interface Props {
  profile: Profile
  onOpenChannels: () => void
}

function relativeActivity(value: string) {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000)
  if (days <= 0) return 'Active today'
  if (days === 1) return 'Active yesterday'
  return `Active ${days} days ago`
}

export default function SkoolAIRooms({ profile, onOpenChannels }: Props) {
  const [rooms, setRooms] = useState<AIRoom[]>([])
  const [activeRoom, setActiveRoom] = useState<AIRoom | null>(null)
  const [messages, setMessages] = useState<AIRoomMessage[]>([])
  const [newRoomName, setNewRoomName] = useState('')
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [provider, setProvider] = useState<AIProvider>('groq')
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  const loadRooms = useCallback(async () => {
    try {
      const next = await api.getAIRooms()
      setRooms(next)
      setActiveRoom(current => {
        if (current) return next.find(room => room.id === current.id) || next[0] || null
        return next[0] || null
      })
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load SKOOLAI rooms.')
    }
  }, [])

  const loadMessages = useCallback(async (roomId: string) => {
    try {
      setMessages(await api.getAIRoomMessages(roomId))
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this room.')
    }
  }, [])

  useEffect(() => { void loadRooms() }, [loadRooms])

  useEffect(() => {
    const channel = supabase.channel('skoolai-rooms')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_rooms' }, () => void loadRooms())
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [loadRooms])

  useEffect(() => {
    if (!activeRoom) {
      setMessages([])
      return
    }
    void loadMessages(activeRoom.id)
    const channel = supabase.channel(`skoolai-room:${activeRoom.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'ai_room_messages',
        filter: `room_id=eq.${activeRoom.id}`,
      }, () => void loadMessages(activeRoom.id))
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [activeRoom?.id, loadMessages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  const createRoom = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!newRoomName.trim()) return
    setCreatingRoom(true)
    setError('')
    try {
      const room = await api.createAIRoom(newRoomName)
      setNewRoomName('')
      setRooms(current => current.some(item => item.id === room.id) ? current : [room, ...current])
      setActiveRoom(room)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create this room.')
    } finally {
      setCreatingRoom(false)
    }
  }

  const send = async () => {
    const text = input.trim()
    if (!text || !activeRoom || sending) return
    const history = messages.slice(-20).map(message => ({
      role: message.role,
      content: message.content,
      username: message.username,
    }))
    setInput('')
    setSending(true)
    setError('')
    try {
      const userMessage = await api.sendAIRoomMessage(activeRoom.id, text, profile.username)
      setMessages(current => current.some(message => message.id === userMessage.id) ? current : [...current, userMessage])
      const response = await getSkoolAIResponse(text, profile.username, undefined, provider, history)
      const botMessage = await api.sendAIRoomMessage(activeRoom.id, response, 'SKOOL AI', 'assistant')
      setMessages(current => current.some(message => message.id === botMessage.id) ? current : [...current, botMessage])
      void loadRooms()
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send this message.')
      setInput(text)
    } finally {
      setSending(false)
    }
  }

  const canDeleteRoom = activeRoom
    && (activeRoom.created_by === profile.userId || profile.isAdmin || profile.isOwner)

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-56 shrink-0 flex-col border-b border-[var(--color-border)] bg-[var(--color-surface)] md:max-h-none md:w-64 md:border-b-0 md:border-r">
        <div className="flex h-12 items-center gap-2 border-b border-[var(--color-border)] px-3">
          <button onClick={onOpenChannels} className="rounded-lg p-2 text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] lg:hidden" aria-label="Open navigation">
            <span aria-hidden="true">☰</span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[var(--color-fg)]">SKOOLAI Rooms</p>
            <p className="text-[10px] text-[var(--color-fg-dim)]">Shared conversations with memory</p>
          </div>
        </div>

        <form onSubmit={createRoom} className="border-b border-[var(--color-border)] p-2">
          <div className="flex gap-1.5">
            <input
              value={newRoomName}
              onChange={event => setNewRoomName(event.target.value)}
              maxLength={60}
              placeholder="New room name"
              className="min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-2.5 py-2 text-xs text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
            />
            <button
              type="submit"
              disabled={!newRoomName.trim() || creatingRoom}
              className="rounded-lg bg-[var(--color-accent)] px-3 text-sm font-bold text-white transition-colors hover:bg-[var(--color-accent-hover)] disabled:opacity-40"
              aria-label="Create SKOOLAI room"
            >
              +
            </button>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto p-2">
          {rooms.length === 0 ? (
            <div className="px-3 py-6 text-center">
              <p className="text-xs font-medium text-[var(--color-fg-muted)]">No rooms yet</p>
              <p className="mt-1 text-[10px] text-[var(--color-fg-dim)]">Create one and start a shared AI conversation.</p>
            </div>
          ) : rooms.map(room => (
            <button
              key={room.id}
              onClick={() => setActiveRoom(room)}
              className={`mb-1 w-full rounded-lg px-3 py-2 text-left transition-colors ${
                activeRoom?.id === room.id
                  ? 'bg-[var(--color-surface-3)] text-[var(--color-fg)]'
                  : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]'
              }`}
            >
              <span className="block truncate text-sm font-medium">{room.name}</span>
              <span className="block text-[10px] text-[var(--color-fg-dim)]">{relativeActivity(room.last_activity_at)}</span>
            </button>
          ))}
        </div>
        <p className="border-t border-[var(--color-border)] px-3 py-2 text-[10px] leading-relaxed text-[var(--color-fg-dim)]">
          Rooms are removed after one month without a message.
        </p>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-bg)]">
        {activeRoom ? (
          <>
            <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[var(--color-border)] px-3 sm:px-4">
              <div className="flex size-8 items-center justify-center rounded-xl bg-purple-500/15 text-lg">✦</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-[var(--color-fg)]">{activeRoom.name}</p>
                <p className="text-[10px] text-[var(--color-fg-dim)]">SKOOLAI remembers the recent conversation in this room</p>
              </div>
              <div className="flex rounded-lg bg-[var(--color-surface-2)] p-1">
                {(['groq', 'openrouter'] as AIProvider[]).map(option => (
                  <button
                    key={option}
                    onClick={() => setProvider(option)}
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                      provider === option
                        ? 'bg-[var(--color-accent)] text-white'
                        : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
                    }`}
                  >
                    {option === 'groq' ? 'Groq' : 'OpenRouter'}
                  </button>
                ))}
              </div>
              {canDeleteRoom && (
                <button
                  onClick={async () => {
                    if (!activeRoom || !window.confirm(`Delete “${activeRoom.name}”?`)) return
                    try {
                      await api.deleteAIRoom(activeRoom.id)
                      setActiveRoom(null)
                      void loadRooms()
                    } catch (deleteError) {
                      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this room.')
                    }
                  }}
                  className="rounded-lg p-2 text-[var(--color-fg-dim)] hover:bg-red-500/10 hover:text-red-400"
                  aria-label="Delete room"
                  title="Delete room"
                >
                  ×
                </button>
              )}
            </header>

            <div className="flex-1 overflow-y-auto p-3 sm:p-5">
              {messages.length === 0 && (
                <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
                  <div className="flex size-16 items-center justify-center rounded-2xl bg-purple-500/15 text-3xl">✦</div>
                  <p className="mt-4 text-lg font-bold text-[var(--color-fg)]">Start the conversation</p>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--color-fg-muted)]">
                    Anyone can join this room. SKOOLAI will use recent messages here to remember what everyone discussed.
                  </p>
                </div>
              )}
              <div className="mx-auto max-w-3xl space-y-4">
                {messages.map(message => {
                  const isBot = message.role === 'assistant'
                  const isOwn = message.user_id === profile.userId && !isBot
                  return (
                    <div key={message.id} className={`flex gap-2.5 ${isOwn ? 'flex-row-reverse' : ''}`}>
                      <div className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        isBot ? 'bg-purple-500/20 text-purple-200' : 'bg-[var(--color-surface-3)] text-[var(--color-fg-muted)]'
                      }`}>
                        {isBot ? 'AI' : message.username.slice(0, 2).toUpperCase()}
                      </div>
                      <div className={`max-w-[85%] ${isOwn ? 'text-right' : ''}`}>
                        <p className="mb-1 text-[10px] font-semibold text-[var(--color-fg-muted)]">
                          {isBot ? 'SKOOL AI' : `@${message.username}`}
                        </p>
                        <div className={`rounded-2xl px-3 py-2 text-left text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          isOwn
                            ? 'rounded-tr-sm bg-[var(--color-accent)] text-white'
                            : 'rounded-tl-sm bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                        }`}>
                          {message.content}
                        </div>
                      </div>
                    </div>
                  )
                })}
                {sending && (
                  <div className="flex gap-2.5">
                    <div className="flex size-8 items-center justify-center rounded-full bg-purple-500/20 text-xs font-bold text-purple-200">AI</div>
                    <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-[var(--color-surface-2)] px-4 py-3">
                      {[0, 1, 2].map(index => <span key={index} className="size-1.5 animate-pulse rounded-full bg-[var(--color-fg-muted)]" />)}
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            <div className="shrink-0 border-t border-[var(--color-border)] p-3 sm:p-4">
              {error && <p className="mx-auto mb-2 max-w-3xl rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
              <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl bg-[var(--color-surface-3)] px-3 py-2">
                <textarea
                  value={input}
                  onChange={event => setInput(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void send()
                    }
                  }}
                  disabled={sending}
                  rows={1}
                  placeholder={`Message ${activeRoom.name}`}
                  className="max-h-36 min-h-8 flex-1 resize-none bg-transparent py-1 text-sm text-[var(--color-fg)] outline-none placeholder:text-[var(--color-fg-dim)] disabled:opacity-50"
                />
                <button
                  onClick={() => void send()}
                  disabled={!input.trim() || sending}
                  className="flex size-8 items-center justify-center rounded-lg bg-[var(--color-accent)] text-white disabled:opacity-40"
                  aria-label="Send message"
                >
                  ↑
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-purple-500/15 text-3xl">✦</div>
            <p className="mt-4 text-lg font-bold text-[var(--color-fg)]">Create a SKOOLAI room</p>
            <p className="mt-1 max-w-sm text-sm text-[var(--color-fg-muted)]">
              Rooms are shared with everyone and keep their own conversation memory.
            </p>
            {error && <p className="mt-4 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
          </div>
        )}
      </section>
    </div>
  )
}
