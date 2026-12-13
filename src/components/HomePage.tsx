import homePreview from '../imports/skoolchat-home-preview.png'

interface Props {
  onOpenWebApp: () => void
}

function WindowsIcon() {
  return (
    <svg className="size-6" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 5.2 10.6 4v7.3H3V5.2Zm8.6-1.35L21 2.5v8.8h-9.4V3.85ZM3 12.3h7.6v7.35L3 18.6v-6.3Zm8.6 0H21v9.2l-9.4-1.3v-7.9Z" />
    </svg>
  )
}

function AndroidIcon() {
  return (
    <svg className="size-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m7.2 5.7-1.35-2.3a.65.65 0 0 1 1.12-.66l1.4 2.38A8.3 8.3 0 0 1 12 4.3c1.3 0 2.53.3 3.63.82l1.4-2.38a.65.65 0 0 1 1.12.66L16.8 5.7A7.4 7.4 0 0 1 20 11.8H4A7.4 7.4 0 0 1 7.2 5.7ZM8.5 9.2a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Zm7 0a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7ZM4 12.8h16v6.7a2 2 0 0 1-2 2h-1v-5a.75.75 0 0 0-1.5 0v5h-7v-5a.75.75 0 0 0-1.5 0v5H6a2 2 0 0 1-2-2v-6.7Z" />
    </svg>
  )
}

function AppleIcon() {
  return (
    <svg className="size-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.05 12.54c.02 2.2 1.93 2.93 1.95 2.94-.02.05-.3 1.02-1 2.02-.6.87-1.23 1.73-2.22 1.75-.97.02-1.28-.57-2.39-.57-1.1 0-1.45.55-2.37.59-.95.03-1.68-.96-2.29-1.83-1.25-1.8-2.2-5.1-.92-7.32a3.55 3.55 0 0 1 3.02-1.83c.94-.02 1.83.63 2.4.63.58 0 1.66-.78 2.8-.67.48.02 1.82.19 2.68 1.45-.07.04-1.6.93-1.58 2.84h-.08ZM15.28 7.05c.5-.6.84-1.44.75-2.27-.72.03-1.6.48-2.12 1.08-.47.54-.88 1.39-.77 2.2.81.06 1.64-.41 2.14-1.01Z" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

const platforms = [
  {
    name: 'Windows desktop',
    detail: 'Install the native SKOOLchat app for Windows.',
    href: 'https://github.com/Ryverwatch/SKOOLchat.for.Windows',
    icon: <WindowsIcon />,
    action: 'Download for Windows',
  },
  {
    name: 'Android',
    detail: 'Download the SKOOLchat app for Android devices.',
    href: 'https://github.com/Ryverwatch/SKOOLchat.for.Android',
    icon: <AndroidIcon />,
    action: 'Download for Android',
  },
  {
    name: 'Apple',
    detail: 'Download the SKOOLchat app for Apple devices.',
    href: 'https://github.com/Ryverwatch/SKOOLchat.for.iPhone',
    icon: <AppleIcon />,
    action: 'Download for Apple',
  },
]

export default function HomePage({ onOpenWebApp }: Props) {
  return (
    <main className="relative h-full min-h-0 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-y-contain bg-bg [-webkit-overflow-scrolling:touch]">
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: 'linear-gradient(#F0EEE8 1px, transparent 1px), linear-gradient(90deg, #F0EEE8 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <div className="pointer-events-none absolute left-1/2 top-32 size-[44rem] -translate-x-1/2 rounded-full bg-accent/10 blur-[140px]" />

      <div className="relative mx-auto flex min-h-full w-full max-w-6xl flex-col px-5 py-5 sm:px-8 sm:py-7">
        <header className="flex items-center justify-between">
          <div className="inline-flex items-baseline gap-0.5" aria-label="SKOOLchat">
            <span className="text-xl font-semibold tracking-tight text-fg">SKOOL</span>
            <span className="text-xl font-semibold tracking-tight text-accent">chat</span>
          </div>
          <button
            onClick={onOpenWebApp}
            className="rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-medium text-fg transition-all hover:border-fg-dim hover:bg-surface-2"
          >
            Sign in
          </button>
        </header>

        <section className="flex flex-1 flex-col items-center justify-center py-14 sm:py-20">
          <div className="mx-auto w-full max-w-5xl text-center">
            <div className="mx-auto mb-6 flex w-fit items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
              Chat wherever you are
            </div>
            <h1 className="mx-auto max-w-3xl text-balance text-4xl font-semibold tracking-[-0.04em] text-fg sm:text-6xl">
              Your school. Your conversations.
              <span className="mt-1 block text-accent">Now on every screen.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-fg-muted sm:text-base">
              Open SKOOLchat in your browser or download the app built for your device.
              Your servers, messages, and friends stay together.
            </p>
            <button
              onClick={onOpenWebApp}
              className="mx-auto mt-8 inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-sm font-semibold text-white transition-all hover:bg-accent-hover"
            >
              Continue in browser
              <ArrowIcon />
            </button>

            <figure className="mx-auto mt-10 w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-surface p-1.5 shadow-2xl shadow-black/40 sm:mt-12 sm:rounded-3xl sm:p-2">
              <img
                src={homePreview}
                alt="SKOOLchat open to a community server with channels, conversations, and the member list"
                className="block h-auto w-full rounded-xl sm:rounded-2xl"
                loading="eager"
                decoding="async"
              />
              <figcaption className="sr-only">The SKOOLchat server and chat experience.</figcaption>
            </figure>
          </div>

          <div className="mt-10 grid w-full max-w-4xl gap-3 sm:mt-14 md:grid-cols-3">
            {platforms.map(platform => {
              const content = (
                <>
                  <div className={`flex size-12 items-center justify-center rounded-xl border ${
                    platform.href
                      ? 'border-accent/20 bg-accent/10 text-accent'
                      : 'border-border bg-surface-3 text-fg-dim'
                  }`}>
                    {platform.icon}
                  </div>
                  <div className="mt-5">
                    <h2 className="text-base font-semibold text-fg">{platform.name}</h2>
                    <p className="mt-1.5 min-h-10 text-xs leading-5 text-fg-muted">{platform.detail}</p>
                  </div>
                  <span className={`mt-6 flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs font-semibold ${
                    platform.href
                      ? 'border-border bg-surface-2 text-fg group-hover:border-accent/40 group-hover:text-accent'
                      : 'border-border bg-surface-2 text-fg-dim'
                  }`}>
                    {platform.action}
                    {platform.href && <ArrowIcon />}
                  </span>
                </>
              )

              return platform.href ? (
                <a
                  key={platform.name}
                  href={platform.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-2xl border border-border bg-surface p-5 shadow-2xl shadow-black/10 transition-all hover:-translate-y-1 hover:border-fg-dim hover:bg-surface-2"
                >
                  {content}
                </a>
              ) : (
                <div key={platform.name} aria-disabled="true" className="rounded-2xl border border-border bg-surface/70 p-5 opacity-70">
                  {content}
                </div>
              )
            })}
          </div>
        </section>

        <footer className="flex flex-col items-center justify-between gap-2 border-t border-border py-5 text-[11px] text-fg-dim sm:flex-row">
          <span>SKOOLchat</span>
          <span>Built for your school community.</span>
        </footer>
      </div>
    </main>
  )
}
