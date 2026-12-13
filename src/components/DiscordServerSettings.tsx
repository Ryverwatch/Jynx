import { useEffect, useMemo, useState } from 'react'
import { api, type ChatServer, type ServerAsset, type ServerBan, type ServerInvite, type ServerMemberDirectoryEntry, type ServerRole } from '../lib/api'
import { RoleManager } from './RoleManager'
import ServerInviteDialog, { serverInviteUrl } from './ServerInviteDialog'

type Tab = 'profile' | 'tag' | 'engagement' | 'emoji' | 'sticker' | 'sound' | 'members' | 'roles' | 'invites' | 'access' | 'bans' | 'delete'

const GROUPS: { label?: string; tabs: { id: Tab; label: string }[] }[] = [
  { tabs: [{ id: 'profile', label: 'Server Profile' }, { id: 'tag', label: 'Server Tag' }, { id: 'engagement', label: 'Engagement' }] },
  { label: 'Expression', tabs: [{ id: 'emoji', label: 'Emoji' }, { id: 'sticker', label: 'Stickers' }, { id: 'sound', label: 'Soundboard' }] },
  { label: 'People', tabs: [{ id: 'members', label: 'Members' }, { id: 'roles', label: 'Roles' }, { id: 'invites', label: 'Invites' }, { id: 'access', label: 'Access' }] },
  { label: 'Moderation', tabs: [{ id: 'bans', label: 'Bans' }] },
]

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-2 block text-[11px] font-semibold uppercase tracking-widest text-fg-muted">{children}</label>
}

function AssetSettings({ serverId, kind }: { serverId: string; kind: ServerAsset['kind'] }) {
  const [assets, setAssets] = useState<ServerAsset[]>([])
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { api.getServerAssets(serverId, kind).then(setAssets).catch(err => setError(err.message)) }, [serverId, kind])
  const title = kind === 'emoji' ? 'Emoji' : kind === 'sticker' ? 'Stickers' : 'Soundboard'
  const accept = kind === 'sound' ? 'audio/mpeg,audio/ogg,audio/wav' : 'image/png,image/jpeg,image/gif,image/webp'
  return (
    <section>
      <h2 className="text-xl font-semibold text-fg">{title}</h2>
      <p className="mt-1 text-sm text-fg-muted">Upload custom {title.toLowerCase()} for this server.</p>
      <form className="mt-6 rounded-xl border border-border bg-surface-2 p-4" onSubmit={async event => {
        event.preventDefault()
        if (!file || !name.trim()) return
        setBusy(true); setError('')
        try {
          const asset = await api.uploadServerAsset(serverId, kind, name, file)
          setAssets(current => [...current, asset]); setName(''); setFile(null)
        } catch (err) { setError(err instanceof Error ? err.message : 'Upload failed.') }
        finally { setBusy(false) }
      }}>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <input value={name} onChange={event => setName(event.target.value.replace(/\s+/g, '-').slice(0, 32))} placeholder={`${kind} name`} className="rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-fg outline-none focus:border-accent" />
          <input type="file" accept={accept} onChange={event => setFile(event.target.files?.[0] || null)} className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-fg-muted file:mr-2 file:rounded file:border-0 file:bg-surface-3 file:px-2 file:py-1 file:text-fg" />
          <button disabled={busy || !file || !name.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-fg disabled:opacity-50">Upload</button>
        </div>
      </form>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {assets.map(asset => <div key={asset.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface-2 p-3">
          {kind === 'sound' ? <audio src={asset.url} controls preload="none" className="h-8 min-w-0 flex-1" /> : <img src={asset.url} alt="" loading="lazy" decoding="async" className="size-10 rounded-lg object-cover" />}
          <span className="min-w-0 flex-1 truncate text-sm text-fg">:{asset.name}:</span>
          <button onClick={() => void api.deleteServerAsset(asset).then(() => setAssets(current => current.filter(item => item.id !== asset.id)))} className="text-xs text-red-400 hover:text-red-300">Delete</button>
        </div>)}
        {!assets.length && <p className="col-span-full rounded-lg border border-dashed border-border p-6 text-center text-sm text-fg-muted">No custom {title.toLowerCase()} yet.</p>}
      </div>
      {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
    </section>
  )
}

function MembersSettings({ serverId, ownerId }: { serverId: string; ownerId: string | null }) {
  const [members, setMembers] = useState<ServerMemberDirectoryEntry[]>([])
  const [roles, setRoles] = useState<ServerRole[]>([])
  const [error, setError] = useState('')
  const load = () => Promise.all([api.getServerMemberDirectory(serverId), api.getRoles(serverId)]).then(([m, r]) => { setMembers(m); setRoles(r.filter(role => !role.is_default)) }).catch(err => setError(err.message))
  useEffect(() => { void load() }, [serverId])
  return <section><h2 className="text-xl font-semibold text-fg">Members</h2><p className="mt-1 text-sm text-fg-muted">Assign roles or remove members from this server.</p>
    <div className="mt-5 space-y-2">{members.map(member => <div key={member.user_id} className="rounded-lg border border-border bg-surface-2 p-3">
      <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-fg">{member.display_name || member.username}</p><p className="truncate text-xs text-fg-muted">@{member.username}</p></div>
        {member.user_id !== ownerId && <button onClick={() => { if (confirm(`Remove @${member.username}?`)) void api.kickServerMember(serverId, member.user_id).then(load).catch(err => setError(err.message)) }} className="text-xs text-red-400">Kick</button>}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">{roles.map(role => {
        const assigned = member.role_ids.includes(role.id)
        return <button key={role.id} onClick={() => void (assigned ? api.removeRoleMember(role.id, member.user_id) : api.assignRoleByUsername(role.id, member.username)).then(load).catch(err => setError(err.message))} className={`rounded-full border px-2 py-1 text-[10px] font-medium ${assigned ? 'border-accent bg-accent/15 text-fg' : 'border-border text-fg-muted hover:text-fg'}`}><span className="mr-1 inline-block size-1.5 rounded-full" style={{ backgroundColor: role.color }} />{role.name}</button>
      })}</div>
    </div>)}</div>{error && <p className="mt-4 text-sm text-red-300">{error}</p>}</section>
}

function InvitesSettings({ serverId, serverName }: { serverId: string; serverName: string }) {
  const [invites, setInvites] = useState<ServerInvite[]>([])
  const [creatorOpen, setCreatorOpen] = useState(false)
  const [editingCode, setEditingCode] = useState('')
  const [nextCode, setNextCode] = useState('')
  const [busyCode, setBusyCode] = useState('')
  const [copiedCode, setCopiedCode] = useState('')
  const [error, setError] = useState('')
  const load = () => api.getServerInvites(serverId).then(setInvites).catch(err => setError(err.message))
  useEffect(() => { void load() }, [serverId])
  const copyInvite = async (code: string) => {
    await navigator.clipboard.writeText(serverInviteUrl(code))
    setCopiedCode(code)
    window.setTimeout(() => setCopiedCode(current => current === code ? '' : current), 1800)
  }
  const saveCode = async (oldCode: string) => {
    setBusyCode(oldCode)
    setError('')
    try {
      await api.updateServerInvite(serverId, oldCode, nextCode)
      setEditingCode('')
      await load()
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update this invite.')
    } finally {
      setBusyCode('')
    }
  }
  const deleteInvite = async (code: string) => {
    if (!confirm(`Delete the invite /${code}? Anyone using it will no longer be able to join.`)) return
    setBusyCode(code)
    setError('')
    try {
      await api.deleteServerInvite(serverId, code)
      await load()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this invite.')
    } finally {
      setBusyCode('')
    }
  }
  return (
    <section>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold text-fg">Invites</h2>
          <p className="mt-1 text-sm text-fg-muted">Copy, rename, or permanently delete this server’s invite links.</p>
        </div>
        <button onClick={() => setCreatorOpen(true)} className="shrink-0 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white">Create invite</button>
      </div>
      <div className="mt-5 space-y-3">
        {invites.map(invite => {
          const expired = invite.expires_at ? new Date(invite.expires_at).getTime() <= Date.now() : false
          const unavailable = invite.revoked || expired
          return (
            <article key={invite.code} className="rounded-xl border border-border bg-surface-2 p-4">
              {editingCode === invite.code ? (
                <form onSubmit={event => { event.preventDefault(); void saveCode(invite.code) }}>
                  <label className="mb-2 block text-[11px] font-semibold uppercase tracking-widest text-fg-muted">Custom invite ending</label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="flex min-w-0 flex-1 overflow-hidden rounded-lg border border-border bg-surface focus-within:border-accent">
                      <span className="flex items-center border-r border-border px-3 text-xs text-fg-dim">/invite/</span>
                      <input
                        autoFocus
                        value={nextCode}
                        onChange={event => setNextCode(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32))}
                        minLength={3}
                        maxLength={32}
                        pattern="[a-z0-9][a-z0-9_-]{2,31}"
                        className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-mono text-sm text-fg outline-none"
                      />
                    </div>
                    <button type="button" onClick={() => setEditingCode('')} className="rounded-lg px-3 py-2 text-xs text-fg-muted hover:bg-surface-3 hover:text-fg">Cancel</button>
                    <button disabled={busyCode === invite.code} className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                      {busyCode === invite.code ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-fg-muted">The previous link stops working immediately and becomes available for another invite.</p>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">/invite/{invite.code}</code>
                    <span className={`rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${unavailable ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}>
                      {invite.revoked ? 'Revoked' : expired ? 'Expired' : 'Active'}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
                    <span>{invite.uses.toLocaleString()} {invite.uses === 1 ? 'use' : 'uses'}</span>
                    <span>{invite.expires_at ? `Expires ${new Date(invite.expires_at).toLocaleString()}` : 'Never expires'}</span>
                    <span>Created {new Date(invite.created_at).toLocaleDateString()}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={() => void copyInvite(invite.code).catch(() => setError('Could not copy this invite.'))} className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-fg-muted hover:bg-surface-3 hover:text-fg">
                      {copiedCode === invite.code ? 'Copied' : 'Copy link'}
                    </button>
                    <button onClick={() => { setEditingCode(invite.code); setNextCode(invite.code); setError('') }} className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-fg-muted hover:bg-surface-3 hover:text-fg">Edit custom link</button>
                    <button disabled={busyCode === invite.code} onClick={() => void deleteInvite(invite.code)} className="rounded-lg border border-red-500/25 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50">
                      {busyCode === invite.code ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </>
              )}
            </article>
          )
        })}
        {!invites.length && <div className="rounded-xl border border-dashed border-border p-8 text-center"><p className="text-sm font-medium text-fg">No invite links yet</p><p className="mt-1 text-xs text-fg-muted">Members can create invites from the server menu.</p></div>}
      </div>
      {error && <p className="mt-4 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {creatorOpen && <ServerInviteDialog serverId={serverId} serverName={serverName} onClose={() => setCreatorOpen(false)} onCreated={() => void load()} />}
    </section>
  )
}

function BansSettings({ serverId }: { serverId: string }) {
  const [bans, setBans] = useState<ServerBan[]>([])
  const [username, setUsername] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const load = () => api.getServerBans(serverId).then(setBans).catch(err => setError(err.message))
  useEffect(() => { void load() }, [serverId])
  return <section><h2 className="text-xl font-semibold text-fg">Bans</h2><p className="mt-1 text-sm text-fg-muted">Ban members from this server without affecting other servers.</p>
    <form className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={event => { event.preventDefault(); void api.banServerMember(serverId, username, reason).then(() => { setUsername(''); setReason(''); return load() }).catch(err => setError(err.message)) }}><input value={username} onChange={event => setUsername(event.target.value)} placeholder="@username" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-fg" /><input value={reason} onChange={event => setReason(event.target.value)} placeholder="Reason" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-fg" /><button className="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white">Ban</button></form>
    <div className="mt-5 space-y-2">{bans.map(ban => <div key={ban.user_id} className="flex items-center gap-3 rounded-lg border border-border bg-surface-2 p-3"><div className="min-w-0 flex-1"><p className="text-sm text-fg">@{ban.username}</p><p className="text-xs text-fg-muted">{ban.reason}</p></div><button onClick={() => void api.unbanServerMember(serverId, ban.user_id).then(load)} className="text-xs text-red-400">Unban</button></div>)}</div>{error && <p className="mt-4 text-sm text-red-300">{error}</p>}</section>
}

export default function DiscordServerSettings({ server, currentUserId, isGlobalOwner, canManageOverview, canManageRoles, canCreateInvites, initialTab = 'profile', onClose, onSaved, onDeleted }: {
  server: ChatServer
  currentUserId: string
  isGlobalOwner: boolean
  canManageOverview: boolean
  canManageRoles: boolean
  canCreateInvites: boolean
  initialTab?: 'profile' | 'roles'
  onClose: () => void
  onSaved: () => void
  onDeleted: () => void
}) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [name, setName] = useState(server.name)
  const [description, setDescription] = useState(server.description || '')
  const [bannerColor, setBannerColor] = useState(server.banner_color || '#B3241F')
  const [traits, setTraits] = useState((server.traits || []).join(', '))
  const [games, setGames] = useState((server.games || []).join(', '))
  const [welcomeMessage, setWelcomeMessage] = useState(server.welcome_message || '')
  const [verification, setVerification] = useState(server.verification_level || 'none')
  const [notifications, setNotifications] = useState(server.default_notifications || 'all')
  const [iconUrl, setIconUrl] = useState(server.icon_url)
  const [discoverable, setDiscoverable] = useState(server.discoverable)
  const [discoveryTags, setDiscoveryTags] = useState((server.discovery_tags || []).join(', '))
  const [serverTag, setServerTag] = useState(server.server_tag || '')
  const [error, setError] = useState('')
  const owner = server.owner_id === currentUserId || (server.is_system && isGlobalOwner)
  const allowedTabs = useMemo(() => new Set<Tab>([
    ...(canManageOverview ? ['profile', 'engagement', 'emoji', 'sticker', 'sound', 'access', 'bans'] as Tab[] : []),
    ...(owner ? ['tag'] as Tab[] : []),
    ...(owner && !server.is_system ? ['delete'] as Tab[] : []),
    ...(canManageRoles ? ['members', 'roles'] as Tab[] : []),
    ...(canCreateInvites ? ['invites'] as Tab[] : []),
  ]), [canManageOverview, canManageRoles, canCreateInvites, owner])

  useEffect(() => { if (!allowedTabs.has(tab)) setTab([...allowedTabs][0] || 'profile') }, [allowedTabs, tab])
  const saveProfile = async () => {
    await api.updateServerProfile(server.id, {
      name, description, bannerColor,
      traits: traits.split(',').map(v => v.trim()).filter(Boolean).slice(0, 5),
      games: games.split(',').map(v => v.trim()).filter(Boolean).slice(0, 10),
      welcomeMessage, verificationLevel: verification, defaultNotifications: notifications,
      discoverable, discoveryTags: discoveryTags.split(',').map(v => v.trim().toLowerCase()).filter(Boolean).slice(0, 5),
    })
    onSaved()
  }

  return <div className="fixed inset-0 z-[110] flex bg-bg" role="dialog" aria-modal="true">
    <aside className="w-64 shrink-0 overflow-y-auto border-r border-border bg-surface p-4">
      <p className="mb-3 truncate px-2 text-xs font-semibold text-fg-muted">{server.name}</p>
      {GROUPS.map((group, index) => <div key={index} className={index ? 'mt-4 border-t border-border pt-4' : ''}>{group.label && <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-widest text-fg-dim">{group.label}</p>}{group.tabs.filter(item => allowedTabs.has(item.id)).map(item => <button key={item.id} onClick={() => setTab(item.id)} className={`mb-0.5 w-full rounded-md px-2 py-2 text-left text-sm ${tab === item.id ? 'bg-surface-3 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}>{item.label}</button>)}</div>)}
      {owner && !server.is_system && <button onClick={() => setTab('delete')} className={`mt-4 w-full border-t border-border px-2 pt-4 text-left text-sm text-red-400 ${tab === 'delete' ? 'font-semibold' : ''}`}>Delete Server</button>}
    </aside>
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="sticky top-0 z-10 flex justify-end bg-bg/90 p-5 backdrop-blur"><button onClick={onClose} className="flex size-9 items-center justify-center rounded-full border border-border text-lg text-fg-muted hover:text-fg">×</button></div>
      <div className="mx-auto max-w-3xl px-6 pb-16">
        {tab === 'profile' && <section><h2 className="text-xl font-semibold text-fg">Server Profile</h2><p className="mt-1 text-sm text-fg-muted">Customize how your server appears across SKOOLchat.</p>
          <div className="mt-6 space-y-5"><div><FieldLabel>Name</FieldLabel><input value={name} onChange={e => setName(e.target.value)} maxLength={60} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /></div><div><FieldLabel>Server icon</FieldLabel><div className="flex items-center gap-4">{iconUrl ? <img src={iconUrl} alt="" className="size-16 rounded-xl object-cover" /> : <span className="flex size-16 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ backgroundColor: server.icon_color }}>{name.slice(0, 2).toUpperCase()}</span>}<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={e => { const file = e.target.files?.[0]; if (file) void api.uploadServerIcon(server.id, file).then(url => { setIconUrl(url); onSaved() }).catch(err => setError(err.message)) }} className="text-xs text-fg-muted file:mr-2 file:rounded file:border-0 file:bg-accent file:px-3 file:py-2 file:text-fg" /></div></div><div><FieldLabel>Banner color</FieldLabel><input type="color" value={bannerColor} onChange={e => setBannerColor(e.target.value)} className="h-12 w-24 rounded border border-border bg-surface p-1" /></div><div><FieldLabel>Traits</FieldLabel><input value={traits} onChange={e => setTraits(e.target.value)} placeholder="friendly, gaming, study" className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /></div><div><FieldLabel>Description</FieldLabel><textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={300} rows={4} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /></div><div><FieldLabel>Games</FieldLabel><input value={games} onChange={e => setGames(e.target.value)} placeholder="Minecraft, Fortnite" className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /></div><div><FieldLabel>Discovery tags</FieldLabel><input value={discoveryTags} onChange={e => setDiscoveryTags(e.target.value)} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /></div><label className="flex gap-3 rounded-lg border border-border bg-surface p-4"><input type="checkbox" checked={discoverable} onChange={e => setDiscoverable(e.target.checked)} className="accent-accent" /><span className="text-sm text-fg">Publish in Server Discovery</span></label><button onClick={() => void saveProfile().catch(err => setError(err.message))} className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-fg">Save Changes</button></div></section>}
        {tab === 'tag' && <section><h2 className="text-xl font-semibold text-fg">Server Tag</h2><p className="mt-1 text-sm text-fg-muted">Create a 2–4 character tag members can equip.</p><div className="mt-6 flex gap-3"><input value={serverTag} onChange={e => setServerTag(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))} className="w-32 rounded-lg border border-border bg-surface px-3 py-3 font-mono text-fg" /><button onClick={() => void api.updateServerTag(server.id, serverTag).then(onSaved).catch(err => setError(err.message))} className="rounded-lg bg-accent px-4 text-sm font-semibold text-fg">Save Tag</button></div></section>}
        {tab === 'engagement' && <section><h2 className="text-xl font-semibold text-fg">Engagement</h2><p className="mt-1 text-sm text-fg-muted">Set the message members see when they join.</p><div className="mt-6"><FieldLabel>Welcome message</FieldLabel><textarea value={welcomeMessage} onChange={e => setWelcomeMessage(e.target.value)} rows={5} maxLength={500} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg" /><button onClick={() => void saveProfile().catch(err => setError(err.message))} className="mt-4 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-fg">Save</button></div></section>}
        {tab === 'emoji' && <AssetSettings serverId={server.id} kind="emoji" />}{tab === 'sticker' && <AssetSettings serverId={server.id} kind="sticker" />}{tab === 'sound' && <AssetSettings serverId={server.id} kind="sound" />}
        {tab === 'members' && <MembersSettings serverId={server.id} ownerId={server.owner_id} />}{tab === 'roles' && <RoleManager serverId={server.id} onClose={onClose} embedded />}{tab === 'invites' && <InvitesSettings serverId={server.id} serverName={server.name} />}
        {tab === 'access' && <section><h2 className="text-xl font-semibold text-fg">Access</h2><p className="mt-1 text-sm text-fg-muted">Control verification and default notifications.</p><div className="mt-6 space-y-5"><div><FieldLabel>Verification level</FieldLabel><select value={verification} onChange={e => setVerification(e.target.value as ChatServer['verification_level'])} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg"><option value="none">None</option><option value="low">Verified email</option><option value="medium">Registered for 5 minutes</option><option value="high">Member for 10 minutes</option></select></div><div><FieldLabel>Default notifications</FieldLabel><select value={notifications} onChange={e => setNotifications(e.target.value as ChatServer['default_notifications'])} className="w-full rounded-lg border border-border bg-surface px-3 py-3 text-fg"><option value="all">All messages</option><option value="mentions">Only mentions</option></select></div><button onClick={() => void saveProfile().catch(err => setError(err.message))} className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-fg">Save</button></div></section>}
        {tab === 'bans' && <BansSettings serverId={server.id} />}
        {tab === 'delete' && <section><h2 className="text-xl font-semibold text-red-400">Delete Server</h2><p className="mt-2 text-sm text-fg-muted">This permanently deletes every channel, role, message, invite, and asset in this server.</p><button onClick={() => { if (confirm(`Permanently delete ${server.name}?`)) void api.deleteServer(server.id).then(onDeleted).catch(err => setError(err.message)) }} className="mt-6 rounded-lg bg-red-500 px-5 py-3 text-sm font-semibold text-white">Delete {server.name}</button></section>}
        {error && <p className="mt-5 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </div>
    </main>
  </div>
}
