import { useState, useRef, useEffect } from 'react'
import type { Profile } from '../App'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

interface Props {
  profile: Profile
  apiKey: string
  onClose: () => void
  onOpenSettings: () => void
}

const SYSTEM_PROMPT = `You are a friendly and helpful AI assistant for SKOOLchat, a school community chat app.
You help students with questions, homework, creative projects, and general conversation.
Be encouraging, age-appropriate, and supportive. Keep responses concise unless detail is needed.
Never generate harmful, inappropriate, or offensive content.`

export default function AIChat({ profile, apiKey, onClose, onOpenSettings }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const send = async () => {
    const text = input.trim()
    if (!text || loading) return
    if (!apiKey) { setError('no_key'); return }

    const userMsg: Message = { role: 'user', content: text }
    const history = [...messages, userMsg]
    setMessages(history)
    setInput('')
    setLoading(true)
    setError('')

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 1024,
          system: SYSTEM_PROMPT,
          messages: history.map((m) => ({ role: m.role, content: m.content })),
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.error?.message || `API error ${res.status}`)
      }
      const data = await res.json()
      const reply = data.content?.[0]?.text || '(no response)'
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }])
    } catch (e: any) {
      setError(e.message || 'Something went wrong')
      setMessages((prev) => prev.slice(0, -1))
      setInput(text)
    } finally {
      setLoading(false)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  return (
    <div className="w-80 flex flex-col border-l border-[var(--color-border)] bg-[var(--color-surface)] flex-shrink-0">
      {/* Header */}
      <div className="h-12 flex items-center px-3 gap-2 border-b border-[var(--color-border)] flex-shrink-0">
        <span className="text-[var(--color-accent)] text-lg">✨</span>
        <span className="font-semibold text-sm text-[var(--color-fg)] flex-1">AI Assistant</span>
        <button
          onClick={() => { setMessages([]); setError('') }}
          title="Clear conversation"
          className="p-1.5 text-[var(--color-fg-dim)] hover:text-[var(--color-fg)] transition-colors rounded"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
          </svg>
        </button>
        <button
          onClick={onClose}
          className="p-1.5 text-[var(--color-fg-dim)] hover:text-[var(--color-fg)] transition-colors rounded"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      {/* No API key */}
      {!apiKey ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
          <span className="text-4xl">🔑</span>
          <p className="text-sm font-medium text-[var(--color-fg)]">API key required</p>
          <p className="text-xs text-[var(--color-fg-muted)] leading-relaxed">
            Add your Anthropic API key in Settings → AI Assistant to enable the AI chat.
          </p>
          <button
            onClick={onOpenSettings}
            className="mt-1 px-3 py-2 bg-[var(--color-accent)] text-white text-xs font-semibold rounded-lg hover:bg-[var(--color-accent-hover)] transition-colors"
          >
            Open Settings
          </button>
        </div>
      ) : (
        <>
          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full gap-2 py-8 text-center">
                <span className="text-3xl">✨</span>
                <p className="text-sm font-medium text-[var(--color-fg)]">Hi, {profile.username}!</p>
                <p className="text-xs text-[var(--color-fg-muted)] leading-relaxed max-w-[200px]">
                  Ask me anything — homework help, ideas, questions, or just chat.
                </p>
              </div>
            )}

            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {msg.role === 'assistant' && (
                  <div className="w-6 h-6 rounded-full bg-[var(--color-accent)] flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-xs">✨</span>
                  </div>
                )}
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    msg.role === 'user'
                      ? 'bg-[var(--color-accent)] text-white rounded-tr-sm'
                      : 'bg-[var(--color-surface-2)] text-[var(--color-fg)] rounded-tl-sm'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex gap-2">
                <div className="w-6 h-6 rounded-full bg-[var(--color-accent)] flex items-center justify-center flex-shrink-0">
                  <span className="text-xs">✨</span>
                </div>
                <div className="bg-[var(--color-surface-2)] rounded-2xl rounded-tl-sm px-3 py-2.5 flex gap-1 items-center">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-fg-muted)] animate-bounce"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}

            {error && error !== 'no_key' && (
              <div className="text-xs text-red-400 bg-red-400/10 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="p-3 border-t border-[var(--color-border)] flex-shrink-0">
            <div className="bg-[var(--color-surface-2)] rounded-xl flex items-end gap-2 px-3 py-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask anything…"
                disabled={loading}
                rows={1}
                className="flex-1 bg-transparent text-sm text-[var(--color-fg)] placeholder:text-[var(--color-fg-muted)] resize-none outline-none max-h-28 leading-relaxed disabled:opacity-50"
              />
              <button
                onClick={send}
                disabled={!input.trim() || loading}
                className="text-[var(--color-accent)] hover:text-white disabled:text-[var(--color-fg-dim)] transition-colors flex-shrink-0 pb-0.5"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M2 21l21-9L2 3v7l15 2-15 2v7z"/>
                </svg>
              </button>
            </div>
            <p className="text-[10px] text-[var(--color-fg-dim)] mt-1.5 text-center">Powered by Claude · Shift+Enter for newline</p>
          </div>
        </>
      )}
    </div>
  )
}
