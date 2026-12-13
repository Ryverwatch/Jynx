import { useState } from 'react'
import { useEffect } from 'react'
import { api, type ChatServer, type DiscoverableServer } from '../lib/api'
import { RoleManager } from './RoleManager'

interface Props {
  servers: ChatServer[]
  activeServerId: string
  onSelect: (serverId: string) => void
  onCreated: (serverId: string) => void
  onHome: () => void
}

export default function ServerRail({ servers, activeServerId, onSelect, onCreated, onHome }: Props) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [value, setValue] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [discoveryOpen, setDiscoveryOpen] = useState(false)
  const [discovery, setDiscovery] = useState<DiscoverableServer[]>([])
  const [search, setSearch] = useState('')
  const [discoveryLoading, setDiscoveryLoading] = useState(false)

  useEffect(() => {
    if (!discoveryOpen) return
    const timer = window.setTimeout(() => {
      setDiscoveryLoading(true)
      api.discoverServers(search)
        .then(setDiscovery)
        .catch(err => setError(err.message))
        .finally(() => setDiscoveryLoading(false))
    }, 200)
    return () => window.clearTimeout(timer)
  }, [discoveryOpen, search])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!value.trim()) return
    setLoading(true)
    setError('')
    try {
      const serverId = mode === 'create'
        ? await api.createServer(value)
        : await api.joinServerInvite(value.trim().replace(/^.*\/invite\//, ''))
      setValue('')
      setOpen(false)
      onCreated(serverId)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not ${mode} server.`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <nav className="hidden w-[4.5rem] shrink-0 flex-col items-center gap-2 border-r border-border bg-bg py-3 lg:flex" aria-label="Servers">
        <button
          onClick={onHome}
          className="group relative flex size-12 items-center justify-center rounded-2xl bg-accent text-white transition-all hover:rounded-xl hover:bg-accent-hover"
          aria-label="SKOOLchat Home"
          title="SKOOLchat Home"
        >
          <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
          </svg>
        </button>
        <div className="mb-1 h-px w-8 bg-border" />
        {servers.map(server => {
          const active = server.id === activeServerId
          return (
            <button
              key={server.id}
              onClick={() => onSelect(server.id)}
              className={`group relative flex size-12 items-center justify-center overflow-hidden font-semibold text-fg transition-all ${
                active ? 'rounded-xl' : 'rounded-3xl hover:rounded-xl'
              }`}
              style={{ backgroundColor: server.icon_color }}
              title={server.name}
              aria-label={server.name}
              aria-current={active ? 'page' : undefined}
            >
              {active && <span className="absolute -left-3 h-8 w-1 rounded-r bg-fg" />}
              {server.icon_url ? <img src={server.icon_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <span>{server.name.slice(0, 2).toUpperCase()}</span>}
            </button>
          )
        })}
        <div className="my-1 h-px w-8 bg-border" />
        <button
          id="skoolchat-server-discovery"
          onClick={() => { setError(''); setDiscoveryOpen(true) }}
          className="flex size-12 items-center justify-center rounded-3xl bg-surface-2 text-fg-muted transition-all hover:rounded-xl hover:bg-accent hover:text-white"
          aria-label="Explore public servers"
          title="Server Discovery"
        >
          <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
          </svg>
        </button>
        <button
          id="skoolchat-add-server"
          onClick={() => setOpen(true)}
          className="flex size-12 items-center justify-center rounded-3xl bg-surface-2 text-xl text-green transition-all hover:rounded-xl hover:bg-green hover:text-white"
          aria-label="Add a server"
          title="Add a server"
        >
          +
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6">
            <div className="mb-5 flex items-start">
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-medium text-fg">{mode === 'create' ? 'Create your server' : 'Join a server'}</h2>
                <p className="mt-1 text-sm text-fg-muted">
                  {mode === 'create' ? 'Your new space gets its own channels, members, and roles.' : 'Enter an invite code or paste a SKOOLchat invite link.'}
                </p>
              </div>
              <button onClick={() => setOpen(false)} className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
            </div>

            <div className="mb-5 flex rounded-lg bg-surface-2 p-1">
              {(['create', 'join'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => { setMode(tab); setError(''); setValue('') }}
                  className={`flex-1 rounded-md py-2 text-sm font-medium ${mode === tab ? 'bg-surface-3 text-fg' : 'text-fg-muted hover:text-fg'}`}
                >
                  {tab === 'create' ? 'Create' : 'Join'}
                </button>
              ))}
            </div>

            <form onSubmit={submit}>
              <label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">
                {mode === 'create' ? 'Server name' : 'Invite'}
              </label>
              <input
                autoFocus
                value={value}
                onChange={event => setValue(event.target.value)}
                maxLength={mode === 'create' ? 60 : 200}
                placeholder={mode === 'create' ? 'My server' : 'code or /invite/code'}
                className="w-full rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent"
              />
              {error && <p className="mt-3 rounded-lg border border-red-500/25 bg-red-500/10 p-2 text-xs text-red-300">{error}</p>}
              <button disabled={loading || !value.trim()} className="mt-4 w-full rounded-lg bg-accent py-3 text-sm font-semibold text-fg disabled:opacity-50">
                {loading ? 'Please wait…' : mode === 'create' ? 'Create server' : 'Join server'}
              </button>
            </form>
          </div>
        </div>
      )}

      {discoveryOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border p-5">
              <div className="flex items-start">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-medium text-fg">Server Discovery</h2>
                  <p className="mt-1 text-sm text-fg-muted">Find public communities and join instantly.</p>
                </div>
                <button onClick={() => setDiscoveryOpen(false)} className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
              </div>
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search servers or tags" className="mt-4 w-full rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent" />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {discoveryLoading && !discovery.length ? (
                <p className="py-12 text-center text-sm text-fg-muted">Searching communities…</p>
              ) : discovery.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {discovery.map(server => (
                    <article key={server.id} className="rounded-xl border border-border bg-surface-2 p-4">
                      <div className="flex items-start gap-3">
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white" style={{ backgroundColor: server.icon_color }}>{server.name.slice(0, 2).toUpperCase()}</span>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-sm font-semibold text-fg">{server.name}</h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-muted">{server.description || 'A public SKOOLchat community.'}</p>
                        </div>
                      </div>
                      {!!server.discovery_tags.length && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {server.discovery_tags.map(tag => <span key={tag} className="rounded bg-surface-3 px-2 py-1 text-[10px] text-fg-muted">{tag}</span>)}
                        </div>
                      )}
                      <div className="mt-4 flex items-center justify-between">
                        <span className="text-xs text-fg-muted">{server.member_count} {server.member_count === 1 ? 'member' : 'members'}</span>
                        <button
                          disabled={server.joined}
                          onClick={async () => {
                            try {
                              const serverId = await api.joinDiscoveredServer(server.id)
                              setDiscovery(current => current.map(entry => entry.id === server.id ? { ...entry, joined: true } : entry))
                              setDiscoveryOpen(false)
                              onCreated(serverId)
                            } catch (err) { setError(err instanceof Error ? err.message : 'Could not join server.') }
                          }}
                          className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-fg disabled:bg-surface-3 disabled:text-fg-muted"
                        >
                          {server.joined ? 'Joined' : 'Join'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : <p className="py-12 text-center text-sm text-fg-muted">No public servers match your search.</p>}
              {error && <p className="mt-4 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export function ServerSettings({ server, onClose, onSaved, canEditTag = false, canManageRoles = false, canManageOverview = true, initialTab = 'overview' }: {
  server: ChatServer
  onClose: () => void
  onSaved: () => void
  canEditTag?: boolean
  canManageRoles?: boolean
  canManageOverview?: boolean
  initialTab?: 'overview' | 'roles'
}) {
  const [name, setName] = useState(server.name)
  const [description, setDescription] = useState(server.description || '')
  const [discoverable, setDiscoverable] = useState(server.discoverable)
  const [tags, setTags] = useState((server.discovery_tags || []).join(', '))
  const [serverTag, setServerTag] = useState(server.server_tag || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'overview' | 'roles'>(initialTab)

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-start border-b border-border p-5">
          <div className="min-w-0 flex-1"><h2 className="text-xl font-medium text-fg">Server Settings</h2><p className="mt-1 text-sm text-fg-muted">Manage identity and Discovery visibility.</p></div>
          <button onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
        </div>
        <div className="flex min-h-0 flex-1">
          <aside className="w-44 shrink-0 border-r border-border bg-bg/30 p-3">
            {canManageOverview && <button onClick={() => setTab('overview')} className={`mb-1 w-full rounded-md px-3 py-2 text-left text-sm ${tab === 'overview' ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}>Overview</button>}
            {canManageRoles && <button onClick={() => setTab('roles')} className={`mb-1 w-full rounded-md px-3 py-2 text-left text-sm ${tab === 'roles' ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}>Roles & Members</button>}
          </aside>
          {tab === 'roles' && canManageRoles ? (
            <RoleManager serverId={server.id} onClose={onClose} embedded />
          ) : (
            <form
              className="min-w-0 flex-1 overflow-y-auto p-5"
              onSubmit={async event => {
                event.preventDefault()
                setSaving(true)
                setError('')
                try {
                  await api.updateServerSettings(server.id, {
                    name,
                    description,
                    discoverable,
                    discoveryTags: tags.split(',').map(tag => tag.trim().toLowerCase()).filter(Boolean).slice(0, 5),
                  })
                  if (canEditTag && serverTag !== (server.server_tag || '')) await api.updateServerTag(server.id, serverTag)
                  onSaved()
                  onClose()
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not save server settings.')
                } finally {
                  setSaving(false)
                }
              }}
            >
              <label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Server name</label>
              <input value={name} onChange={event => setName(event.target.value)} maxLength={60} required className="mb-4 w-full rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent" />
              <label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Description</label>
              <textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={300} rows={3} placeholder="What is this community about?" className="mb-4 w-full resize-none rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent" />
              <label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Discovery tags</label>
              <input value={tags} onChange={event => setTags(event.target.value)} placeholder="gaming, school, art" className="mb-4 w-full rounded-lg border border-border bg-surface-2 px-3 py-3 text-sm text-fg outline-none focus:border-accent" />
              {canEditTag && <><label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Server tag</label><div className="mb-4 flex items-center gap-3"><input value={serverTag} onChange={event => setServerTag(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))} minLength={serverTag ? 2 : undefined} maxLength={4} placeholder="TAG" className="w-28 rounded-lg border border-border bg-surface-2 px-3 py-3 font-mono text-sm uppercase text-fg outline-none focus:border-accent" /><p className="text-xs leading-relaxed text-fg-muted">Only the server owner can change this 2–4 character account tag.</p></div></>}
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface-2 p-4"><input type="checkbox" checked={discoverable} onChange={event => setDiscoverable(event.target.checked)} className="mt-0.5 accent-accent" /><span><span className="block text-sm font-medium text-fg">Publish to Server Discovery</span><span className="mt-1 block text-xs leading-relaxed text-fg-muted">Anyone can find and join this server without an invite.</span></span></label>
              {error && <p className="mt-4 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-300">{error}</p>}
              <button disabled={saving} className="mt-5 w-full rounded-lg bg-accent py-3 text-sm font-semibold text-fg disabled:opacity-50">{saving ? 'Saving…' : 'Save changes'}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

export function AccountServerTagPicker({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [tags, setTags] = useState<Awaited<ReturnType<typeof api.getMyServerTags>>>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.getMyServerTags()
      .then(setTags)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  const choose = async (serverId: string | null) => {
    setSaving(serverId || 'none')
    setError('')
    try {
      await api.setActiveServerTag(serverId)
      setTags(current => current.map(tag => ({ ...tag, active: tag.server_id === serverId })))
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your server tag.')
    } finally {
      setSaving('')
    }
  }

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6">
        <div className="mb-5 flex items-start">
          <div className="min-w-0 flex-1"><h2 className="text-xl font-medium text-fg">Server Tag</h2><p className="mt-1 text-sm text-fg-muted">Display one tag from any server you’ve joined.</p></div>
          <button onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
        </div>
        {loading ? <p className="py-8 text-center text-sm text-fg-muted">Loading your tags…</p> : (
          <div className="space-y-2">
            {tags.map(tag => (
              <button
                key={tag.server_id}
                disabled={!!saving}
                onClick={() => void choose(tag.server_id)}
                className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${tag.active ? 'border-accent bg-accent/10' : 'border-border bg-surface-2 hover:border-fg-muted'}`}
              >
                <span className="rounded-md px-2 py-1 font-mono text-xs font-bold text-white" style={{ backgroundColor: tag.icon_color }}>{tag.tag}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-fg">{tag.server_name}</span>
                {tag.active && <span className="text-xs font-medium text-accent">Equipped</span>}
              </button>
            ))}
            {!tags.length && <p className="rounded-lg border border-border bg-surface-2 p-4 text-center text-sm text-fg-muted">None of your servers have created a tag yet.</p>}
            <button disabled={!!saving} onClick={() => void choose(null)} className="w-full rounded-lg border border-border py-2.5 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg">Don’t show a server tag</button>
          </div>
        )}
        {error && <p className="mt-4 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-300">{error}</p>}
      </div>
    </div>
  )
}
