import type { Profile } from '../App'

interface Props {
  profile: Profile
  onChoose: (mode: 'chat' | 'ai') => void
}

export default function ChooseScreen({ profile, onChoose }: Props) {
  const displayName = profile.displayName || profile.username

  return (
    <div
      className="size-full overflow-y-auto flex flex-col items-center justify-center gap-6 sm:gap-10 p-4 sm:p-8"
      style={{ backgroundColor: 'var(--color-bg, #0A0A0B)', color: 'var(--color-fg, #F0EEE8)' }}
    >
      {/* Header */}
      <div className="text-center space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">
          Welcome back, <span style={{ color: 'var(--color-accent, #B3241F)' }}>{displayName}</span>
        </h1>
        <p className="text-sm" style={{ color: 'var(--color-fg-muted, #7A7876)' }}>
          Where would you like to go?
        </p>
      </div>

      {/* Cards */}
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-5 w-full max-w-lg">
        <button
          onClick={() => onChoose('chat')}
          className="flex-1 group flex flex-col items-center gap-3 sm:gap-4 rounded-2xl border p-5 sm:p-8 text-left transition-all duration-200"
          style={{
            backgroundColor: 'var(--color-surface, #111113)',
            borderColor: 'var(--color-border, #1E1E21)',
          }}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--color-accent, #B3241F)'
            ;(e.currentTarget as HTMLElement).style.backgroundColor = 'var(--color-surface-2, #18181B)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--color-border, #1E1E21)'
            ;(e.currentTarget as HTMLElement).style.backgroundColor = 'var(--color-surface, #111113)'
          }}
        >
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl"
            style={{ backgroundColor: 'var(--color-surface-3, #1E1E21)' }}
          >
            💬
          </div>
          <div>
            <p className="text-base font-semibold mb-1" style={{ color: 'var(--color-fg, #F0EEE8)' }}>
              Community Chat
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--color-fg-muted, #7A7876)' }}>
              Join channels, talk with others, share images, and hang out in voice.
            </p>
          </div>
          <div
            className="w-full text-center text-xs font-semibold py-2 rounded-xl transition-colors"
            style={{ backgroundColor: 'var(--color-accent, #B3241F)', color: '#fff' }}
          >
            Open Chat
          </div>
        </button>

        <a
          href="https://s3.amazonaws.com/deltamath-demo/index.html"
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 group flex flex-col items-center gap-3 sm:gap-4 rounded-2xl border p-5 sm:p-8 text-left transition-all duration-200 no-underline"
          style={{
            backgroundColor: 'var(--color-surface, #111113)',
            borderColor: 'var(--color-border, #1E1E21)',
          }}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--color-accent, #B3241F)'
            ;(e.currentTarget as HTMLElement).style.backgroundColor = 'var(--color-surface-2, #18181B)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--color-border, #1E1E21)'
            ;(e.currentTarget as HTMLElement).style.backgroundColor = 'var(--color-surface, #111113)'
          }}
        >
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-2xl"
            style={{ background: 'linear-gradient(135deg, #6C5CE7, #a855f7)' }}
          >
            🌐
          </div>
          <div>
            <p className="text-base font-semibold mb-1" style={{ color: 'var(--color-fg, #F0EEE8)' }}>
              DogeUB Proxy
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--color-fg-muted, #7A7876)' }}>
              Access the DogeUB Proxy for browsing and tools.
            </p>
          </div>
          <div
            className="w-full text-center text-xs font-semibold py-2 rounded-xl transition-colors"
            style={{ background: 'rgba(124,58,237,0.15)', color: '#a78bfa' }}
          >
            Open Proxy
          </div>
        </a>
      </div>

      <p className="text-xs" style={{ color: 'var(--color-fg-dim, #5A5856)' }}>
        You can switch between them at any time from the sidebar.
      </p>
    </div>
  )
}
