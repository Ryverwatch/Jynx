import { useEffect, useState } from 'react'
import { api, type ChannelPermissionOverride, type ServerRole } from '../lib/api'

type RoleMember = { userId: string; username: string; displayName: string }

function ModalShell({ title, subtitle, onClose, children }: {
  title: string
  subtitle: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-start border-b border-border p-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-medium text-fg">{title}</h2>
            <p className="mt-1 text-xs text-fg-muted">{subtitle}</p>
          </div>
          <button onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function RoleManager({ serverId, onClose, embedded = false }: { serverId: string; onClose: () => void; embedded?: boolean }) {
  const [roles, setRoles] = useState<ServerRole[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [members, setMembers] = useState<RoleMember[]>([])
  const [newName, setNewName] = useState('')
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')

  const loadRoles = async () => {
    try {
      const next = await api.getRoles(serverId)
      setRoles(next)
      setSelectedId(current => current || next.find(role => !role.is_default)?.id || next[0]?.id || '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load roles.')
    }
  }

  useEffect(() => { void loadRoles() }, [serverId])
  useEffect(() => {
    const role = roles.find(entry => entry.id === selectedId)
    if (!role || role.is_default) { setMembers([]); return }
    api.getRoleMembers(role.id).then(setMembers).catch(err => setError(err.message))
  }, [roles, selectedId])

  const selected = roles.find(role => role.id === selectedId)
  const patchSelected = async (updates: Partial<ServerRole>) => {
    if (!selected) return
    setRoles(current => current.map(role => role.id === selected.id ? { ...role, ...updates } : role))
    try { await api.updateRole(selected.id, updates) } catch (err) { setError(err instanceof Error ? err.message : 'Could not update role.'); void loadRoles() }
  }

  const content = (
      <div className="grid min-h-0 flex-1 grid-cols-[12rem_1fr]">
        <aside className="overflow-y-auto border-r border-border bg-bg/30 p-3">
          <form
            className="mb-3 flex gap-1"
            onSubmit={async event => {
              event.preventDefault()
              if (!newName.trim()) return
              try {
                const role = await api.createRole(newName, '#B3241F', serverId)
                setRoles(current => [role, ...current])
                setSelectedId(role.id)
                setNewName('')
              } catch (err) { setError(err instanceof Error ? err.message : 'Could not create role.') }
            }}
          >
            <input value={newName} onChange={event => setNewName(event.target.value)} maxLength={40} placeholder="New role" className="min-w-0 flex-1 rounded border border-border bg-surface-2 px-2 py-1.5 text-xs text-fg outline-none focus:border-accent" />
            <button className="rounded bg-accent px-2 text-fg" aria-label="Create role">+</button>
          </form>
          <div className="space-y-1">
            {roles.map(role => (
              <button key={role.id} onClick={() => setSelectedId(role.id)} className={`flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm ${selectedId === role.id ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2'}`}>
                <span className="size-2.5 rounded-full" style={{ backgroundColor: role.color }} />
                <span className="truncate">{role.is_default ? '@everyone' : role.name}</span>
              </button>
            ))}
          </div>
        </aside>

        <div className="overflow-y-auto p-5">
          {selected ? (
            <div className="space-y-6">
              <div>
                <label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Role name</label>
                <div className="flex gap-2">
                  <input value={selected.is_default ? '@everyone' : selected.name} disabled={selected.is_default} onChange={event => setRoles(current => current.map(role => role.id === selected.id ? { ...role, name: event.target.value } : role))} onBlur={() => void patchSelected({ name: selected.name })} className="min-w-0 flex-1 rounded border border-border bg-surface-2 px-3 py-2 text-sm text-fg outline-none focus:border-accent disabled:opacity-60" />
                  <input type="color" value={selected.color} disabled={selected.is_default} onChange={event => void patchSelected({ color: event.target.value })} className="h-10 w-12 cursor-pointer rounded border border-border bg-surface-2 p-1 disabled:opacity-50" aria-label="Role color" />
                </div>
              </div>

              <div>
                <p className="mb-2 text-[11px] font-medium uppercase tracking-widest text-fg-muted">Server permissions</p>
                {!selected.is_default && (
                  <label className="mb-3 flex cursor-pointer items-center gap-3 rounded-lg border border-accent/30 bg-accent/10 p-3">
                    <input type="checkbox" checked={selected.administrator} onChange={event => void patchSelected({ administrator: event.target.checked })} className="accent-accent" />
                    <span><span className="block text-sm font-medium text-fg">Administrator</span><span className="block text-xs text-fg-muted">Grants every permission and bypasses all channel restrictions. Off by default.</span></span>
                  </label>
                )}
                {([
                  ['manage_server', 'Manage server', 'Edit the server profile and publish it to Discovery.'],
                  ['manage_roles', 'Manage roles', 'Create roles, edit permissions, and assign members.'],
                  ['manage_channels', 'Manage channels', 'Create, edit, and organize channels.'],
                  ['manage_messages', 'Manage messages', 'Delete messages sent by other members.'],
                  ['create_invites', 'Manage invites', 'View, edit, and delete invite links for this server. All members can create invites.'],
                ] as const).map(([key, label, detail]) => (
                  <label key={key} className="mb-2 flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface-2 p-3">
                    <input type="checkbox" checked={selected.administrator || selected[key]} disabled={selected.administrator} onChange={event => void patchSelected({ [key]: event.target.checked })} className="accent-accent disabled:opacity-50" />
                    <span><span className="block text-sm text-fg">{label}</span><span className="block text-xs text-fg-muted">{detail}</span></span>
                  </label>
                ))}
              </div>

              {!selected.is_default && (
                <>
                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-widest text-fg-muted">Members</p>
                    <form
                      className="mb-3 flex gap-2"
                      onSubmit={async event => {
                        event.preventDefault()
                        try {
                          await api.assignRoleByUsername(selected.id, username)
                          setUsername('')
                          setMembers(await api.getRoleMembers(selected.id))
                        } catch (err) { setError(err instanceof Error ? err.message : 'Could not assign role.') }
                      }}
                    >
                      <input value={username} onChange={event => setUsername(event.target.value)} placeholder="@username" className="min-w-0 flex-1 rounded border border-border bg-surface-2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
                      <button className="rounded bg-accent px-3 text-sm font-medium text-fg">Assign</button>
                    </form>
                    <div className="space-y-1">
                      {members.map(member => (
                        <div key={member.userId} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
                          <div className="min-w-0 flex-1"><p className="truncate text-sm text-fg">{member.displayName}</p><p className="truncate text-xs text-fg-muted">@{member.username}</p></div>
                          <button onClick={async () => { await api.removeRoleMember(selected.id, member.userId); setMembers(current => current.filter(entry => entry.userId !== member.userId)) }} className="text-xs text-fg-muted hover:text-red-400">Remove</button>
                        </div>
                      ))}
                      {!members.length && <p className="py-3 text-center text-xs text-fg-muted">No members have this role.</p>}
                    </div>
                  </div>

                  <button
                    onClick={async () => {
                      if (!confirm(`Delete the ${selected.name} role?`)) return
                      await api.deleteRole(selected.id)
                      setSelectedId('')
                      void loadRoles()
                    }}
                    className="text-xs text-red-400 hover:text-red-300"
                  >
                    Delete role
                  </button>
                </>
              )}
            </div>
          ) : <p className="text-sm text-fg-muted">Create a role to get started.</p>}
          {error && <p className="mt-4 rounded border border-red-500/25 bg-red-500/10 p-2 text-xs text-red-300">{error}</p>}
        </div>
      </div>
  )
  return embedded
    ? content
    : <ModalShell title="Server Roles" subtitle="Create roles, edit permissions, and assign members by username." onClose={onClose}>{content}</ModalShell>
}

type PermissionValue = 'inherit' | 'allow' | 'deny'
const toValue = (value: boolean | null | undefined): PermissionValue => value === true ? 'allow' : value === false ? 'deny' : 'inherit'
const fromValue = (value: PermissionValue) => value === 'allow' ? true : value === 'deny' ? false : null

export function ChannelPermissions({ serverId, channelId, channelName, onClose, onSaved, embedded = false }: {
  serverId: string
  channelId: string
  channelName: string
  onClose: () => void
  onSaved: () => void
  embedded?: boolean
}) {
  const [roles, setRoles] = useState<ServerRole[]>([])
  const [overrides, setOverrides] = useState<Record<string, ChannelPermissionOverride>>({})
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.getRoles(serverId), api.getChannelPermissionOverrides(channelId)])
      .then(([roleRows, overrideRows]) => {
        setRoles(roleRows)
        setOverrides(Object.fromEntries(overrideRows.map(row => [row.role_id, row])))
      })
      .catch(err => setError(err.message))
  }, [channelId, serverId])

  const update = async (roleId: string, key: 'can_view' | 'can_send', value: PermissionValue) => {
    const current = overrides[roleId] || { channel_id: channelId, role_id: roleId, can_view: null, can_send: null }
    const next = { ...current, [key]: fromValue(value) }
    setOverrides(previous => ({ ...previous, [roleId]: next }))
    setSaving(roleId)
    try {
      await api.setChannelPermissionOverride(channelId, roleId, next.can_view, next.can_send)
      onSaved()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save permissions.') }
    finally { setSaving('') }
  }

  const content = (
      <div className="overflow-y-auto p-5">
        <div className="mb-2 grid grid-cols-[1fr_8rem_8rem] gap-3 px-3 text-[10px] font-medium uppercase tracking-widest text-fg-muted">
          <span>Role</span><span>View channel</span><span>Send messages</span>
        </div>
        <div className="space-y-2">
          {roles.map(role => {
            const row = overrides[role.id]
            return (
              <div key={role.id} className="grid grid-cols-[1fr_8rem_8rem] items-center gap-3 rounded-lg border border-border bg-surface-2 p-3">
                <div className="flex min-w-0 items-center gap-2"><span className="size-2.5 rounded-full" style={{ backgroundColor: role.color }} /><span className="truncate text-sm text-fg">{role.is_default ? '@everyone' : role.name}</span></div>
                {(['can_view', 'can_send'] as const).map(key => (
                  <select key={key} value={toValue(row?.[key])} disabled={saving === role.id} onChange={event => void update(role.id, key, event.target.value as PermissionValue)} className="rounded border border-border bg-surface px-2 py-1.5 text-xs text-fg outline-none focus:border-accent">
                    <option value="inherit">Inherit</option>
                    <option value="allow">Allow</option>
                    <option value="deny">Deny</option>
                  </select>
                ))}
              </div>
            )
          })}
        </div>
        {error && <p className="mt-4 rounded border border-red-500/25 bg-red-500/10 p-2 text-xs text-red-300">{error}</p>}
      </div>
  )
  return embedded
    ? content
    : <ModalShell title={`Permissions for #${channelName}`} subtitle="Allow, deny, or inherit access for each server role." onClose={onClose}>{content}</ModalShell>
}

export function ChannelSettings({ serverId, channel, onClose, onSaved }: {
  serverId: string
  channel: { id: string; name: string; description: string; read_only: boolean; type: 'text' | 'voice' | 'category' }
  onClose: () => void
  onSaved: () => void
}) {
  const [tab, setTab] = useState<'overview' | 'permissions'>('overview')
  const [name, setName] = useState(channel.name)
  const [description, setDescription] = useState(channel.description || '')
  const [readOnly, setReadOnly] = useState(channel.read_only)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  return (
    <ModalShell title={`${channel.type === 'category' ? 'Category' : 'Channel'} Settings`} subtitle={`Configure ${channel.name} like a Discord channel.`} onClose={onClose}>
      <div className="flex min-h-0 flex-1">
        <aside className="w-44 shrink-0 border-r border-border bg-bg/30 p-3">
          {(['overview', 'permissions'] as const).map(item => (
            <button key={item} onClick={() => setTab(item)} className={`mb-1 w-full rounded-md px-3 py-2 text-left text-sm capitalize ${tab === item ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}>{item}</button>
          ))}
        </aside>
        <div className="min-w-0 flex-1 overflow-y-auto">
          {tab === 'permissions' ? (
            <ChannelPermissions serverId={serverId} channelId={channel.id} channelName={channel.name} onClose={onClose} onSaved={onSaved} embedded />
          ) : (
            <form
              className="space-y-4 p-5"
              onSubmit={async event => {
                event.preventDefault()
                setSaving(true)
                setError('')
                try {
                  await api.updateChannelSettings(channel.id, name, description, readOnly)
                  onSaved()
                  onClose()
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not save channel settings.')
                } finally {
                  setSaving(false)
                }
              }}
            >
              <div><label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Name</label><input value={name} onChange={event => setName(event.target.value)} required maxLength={80} className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-fg outline-none focus:border-accent" /></div>
              <div><label className="mb-2 block text-[11px] font-medium uppercase tracking-widest text-fg-muted">Description</label><textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={300} rows={3} className="w-full resize-none rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm text-fg outline-none focus:border-accent" /></div>
              {channel.type === 'text' && <label className="flex items-start gap-3 rounded-lg border border-border bg-surface-2 p-3"><input type="checkbox" checked={readOnly} onChange={event => setReadOnly(event.target.checked)} className="mt-0.5 accent-accent" /><span><span className="block text-sm text-fg">Read-only channel</span><span className="block text-xs text-fg-muted">Only owners, administrators, and allowed roles can send.</span></span></label>}
              {error && <p className="rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-300">{error}</p>}
              <button disabled={saving} className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-fg disabled:opacity-50">{saving ? 'Saving…' : 'Save changes'}</button>
            </form>
          )}
        </div>
      </div>
    </ModalShell>
  )
}
