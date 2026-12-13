import { useState, useEffect, useRef } from 'react'
import { type UISettings, THEMES, THEME_LABELS, DEFAULT_SETTINGS } from '../lib/settings'
import { api } from '../lib/api'
import { supabase, supabaseUrl } from '../lib/supabase'
import { FHPS_EMAIL_ERROR, isBlockedFhpsEmail, isFhpsEmail } from '../lib/authRules'
import BanRequests from './BanRequests'
import SuggestionRequests from './SuggestionRequests'
import UserIdLabel from './UserIdLabel'


interface Props {
  settings: UISettings
  onSave: (s: UISettings) => void
  onClose: () => void
  onOpenAvatar: () => void
  userId: string
  username: string
  displayName: string
  bio: string
  bannerColor: string
  bannerUrl?: string
  onDisplayNameSaved: (name: string) => void
  onUsernameSaved: (username: string) => void
  onProfileDetailsSaved: (details: { bio?: string; bannerColor?: string; bannerUrl?: string }) => void
  isAdmin?: boolean
  isOwner?: boolean
}

const ACCENT_PRESETS = [
  '#B3241F', '#E05D44', '#FF6B6B', '#FF9F43',
  '#F9CA24', '#6BCB77', '#4D96FF', '#A855F7',
  '#EC4899', '#06B6D4', '#14B8A6', '#FFFFFF',
]

const PROFILE_COLORS = ['#B3241F', '#5865F2', '#6C5CE7', '#1F8B4C', '#C27C0E', '#34495E']

type Section = 'appearance' | 'messages' | 'suggestions' | 'account' | 'admin' | 'danger'

export default function UserSettings({ settings, onSave, onClose, onOpenAvatar, userId, username, displayName, bio, bannerColor, bannerUrl, onDisplayNameSaved, onUsernameSaved, onProfileDetailsSaved, isAdmin, isOwner }: Props) {
  const [draft, setDraft] = useState<UISettings>(settings)
  const [section, setSection] = useState<Section>('appearance')
  const [aiKey, setAiKey] = useState('')
  const [aiKeySaved, setAiKeySaved] = useState(false)
  const [aiKeyLoading, setAiKeyLoading] = useState(false)
  const [aiKeyError, setAiKeyError] = useState('')
  const [openRouterKey, setOpenRouterKey] = useState('')
  const [openRouterKeySaved, setOpenRouterKeySaved] = useState(false)
  const [openRouterKeyLoading, setOpenRouterKeyLoading] = useState(false)
  const [openRouterKeyError, setOpenRouterKeyError] = useState('')
  const [adminView, setAdminView] = useState<'ai' | 'reports'>('ai')
  const [signOutLoading, setSignOutLoading] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [accountEmail, setAccountEmail] = useState('')
  const [emailDraft, setEmailDraft] = useState('')
  const [emailSaving, setEmailSaving] = useState(false)
  const [emailMessage, setEmailMessage] = useState('')
  const [emailError, setEmailError] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')

  useEffect(() => {
    if (isAdmin) {
      api.getAIKey()
        .then(k => { if (k) setAiKey(k) })
        .catch(error => setAiKeyError(error instanceof Error ? error.message : 'Could not load the Groq API key.'))
      api.getOpenRouterKey()
        .then(k => { if (k) setOpenRouterKey(k) })
        .catch(error => setOpenRouterKeyError(error instanceof Error ? error.message : 'Could not load the OpenRouter API key.'))
    }
  }, [isAdmin])
  // OAuth link state
  const [discordLinked, setDiscordLinked] = useState(false)
  const [discordEmail, setDiscordEmail] = useState<string | null>(null)
  const [discordLinking, setDiscordLinking] = useState(false)
  const [discordError, setDiscordError] = useState('')
  const [discordIdentity, setDiscordIdentity] = useState<any>(null)
  const [epicLinked, setEpicLinked] = useState(false)
  const [epicName, setEpicName] = useState<string | null>(null)
  const [epicLinking, setEpicLinking] = useState(false)
  const [epicError, setEpicError] = useState('')
  const [figmaIdentity, setFigmaIdentity] = useState<any>(null)

  // Danger zone
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const email = data.user?.email ?? ''
      setAccountEmail(email)
      setEmailDraft(email)
      const identities = data.user?.identities ?? []
      const discord = identities.find(i => i.provider === 'discord')
      if (discord) { setDiscordIdentity(discord); setDiscordLinked(true); setDiscordEmail(discord.identity_data?.email ?? null) }
      const epic = identities.find(i => i.provider === 'figma')
      if (epic) { setFigmaIdentity(epic); setEpicLinked(true); setEpicName(epic.identity_data?.name ?? epic.identity_data?.email ?? null) }
    })
  }, [])

  const linkDiscord = async () => {
    setDiscordError('')
    setDiscordLinking(true)
    try {
      const { error } = await supabase.auth.linkIdentity({ provider: 'discord', options: { redirectTo: window.location.origin } })
      if (error) throw error
    } catch (e: any) {
      setDiscordError(e.message || 'Failed to connect Discord')
      setDiscordLinking(false)
    }
  }

  const unlinkDiscord = async () => {
    if (!discordIdentity) return
    setDiscordError('')
    setDiscordLinking(true)
    try {
      const { error } = await supabase.auth.unlinkIdentity(discordIdentity)
      if (error) throw error
      setDiscordLinked(false)
      setDiscordIdentity(null)
      setDiscordEmail(null)
    } catch (e: any) {
      setDiscordError(e.message || 'Failed to unlink Discord')
    } finally {
      setDiscordLinking(false)
    }
  }

  const linkEpic = async () => {
    setEpicError('')
    setEpicLinking(true)
    try {
      const { error } = await supabase.auth.linkIdentity({ provider: 'figma' as any, options: { redirectTo: window.location.origin } })
      if (error) throw error
    } catch (e: any) {
      setEpicError(e.message || 'Failed to connect Figma')
      setEpicLinking(false)
    }
  }

  const unlinkFigma = async () => {
    if (!figmaIdentity) return
    setEpicError('')
    setEpicLinking(true)
    try {
      const { error } = await supabase.auth.unlinkIdentity(figmaIdentity)
      if (error) throw error
      setEpicLinked(false)
      setFigmaIdentity(null)
      setEpicName(null)
    } catch (e: any) {
      setEpicError(e.message || 'Failed to unlink Figma')
    } finally {
      setEpicLinking(false)
    }
  }

  const deleteAccount = async () => {
    setDeleteLoading(true)
    setDeleteError('')
    try {
      await api.deleteOwnAccount()
    } catch (e: any) {
      setDeleteError(e.message || 'Failed to delete account')
      setDeleteLoading(false)
    }
  }

  const signOut = async () => {
    setSignOutLoading(true)
    setSignOutError('')
    const { error } = await supabase.auth.signOut()
    if (error) {
      setSignOutError(error.message)
      setSignOutLoading(false)
    }
  }

  const changeEmail = async () => {
    const email = emailDraft.trim().toLowerCase()
    setEmailError('')
    setEmailMessage('')
    if (!email || !email.includes('@')) {
      setEmailError('Enter a valid email address.')
      return
    }
    if (isBlockedFhpsEmail(email)) {
      setEmailError(FHPS_EMAIL_ERROR)
      return
    }
    if (email === accountEmail.toLowerCase()) return

    setEmailSaving(true)
    try {
      if (isFhpsEmail(email)) {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session) throw new Error('Your session expired. Log in and try again.')
        const response = await fetch(`${supabaseUrl}/functions/v1/server/make-server-b603fe12/account/fhps-email`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error || 'Could not change your email.')
        setAccountEmail(result.email || email)
        setEmailDraft(result.email || email)
        await supabase.auth.refreshSession()
        setEmailMessage('Email changed. FHPS addresses do not require verification.')
      } else {
        const { error } = await supabase.auth.updateUser(
          { email },
          { emailRedirectTo: window.location.origin },
        )
        if (error) throw error
        setEmailMessage('Check your new inbox to verify this address. Your email changes after verification.')
      }
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : 'Could not change your email.')
    } finally {
      setEmailSaving(false)
    }
  }

  const changePassword = async () => {
    setPasswordError('')
    setPasswordMessage('')
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The passwords do not match.')
      return
    }

    setPasswordSaving(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setNewPassword('')
      setConfirmPassword('')
      setPasswordMessage('Password changed successfully.')
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Could not change your password.')
    } finally {
      setPasswordSaving(false)
    }
  }

  const [editingDisplayName, setEditingDisplayName] = useState(false)
  const [displayNameDraft, setDisplayNameDraft] = useState(displayName)
  const [displayNameSaving, setDisplayNameSaving] = useState(false)
  const [displayNameError, setDisplayNameError] = useState('')
  const [editingUsername, setEditingUsername] = useState(false)
  const [usernameDraft, setUsernameDraft] = useState(username)
  const [usernameSaving, setUsernameSaving] = useState(false)
  const [usernameError, setUsernameError] = useState('')
  const [bioDraft, setBioDraft] = useState(bio)
  const [bannerColorDraft, setBannerColorDraft] = useState(bannerColor || PROFILE_COLORS[0])
  const [profileDetailsSaving, setProfileDetailsSaving] = useState(false)
  const [profileDetailsError, setProfileDetailsError] = useState('')
  const [profileDetailsSaved, setProfileDetailsSaved] = useState(false)
  const [bannerUrlDraft, setBannerUrlDraft] = useState(bannerUrl)
  const [bannerUploading, setBannerUploading] = useState(false)
  const bannerInputRef = useRef<HTMLInputElement>(null)

  const uploadBanner = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setProfileDetailsError('')
    if (!file.type.startsWith('image/')) {
      setProfileDetailsError('Choose a PNG, JPG, GIF, or WebP image.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setProfileDetailsError('Banner images must be smaller than 8 MB.')
      return
    }
    setBannerUploading(true)
    try {
      const url = await api.uploadBanner(file)
      setBannerUrlDraft(url)
      onProfileDetailsSaved({ bannerUrl: url })
    } catch (error) {
      setProfileDetailsError(error instanceof Error ? error.message : 'Could not upload your banner.')
    } finally {
      setBannerUploading(false)
    }
  }

  const removeBanner = async () => {
    setProfileDetailsError('')
    setBannerUploading(true)
    try {
      await api.removeBanner()
      setBannerUrlDraft(undefined)
      onProfileDetailsSaved({ bannerUrl: undefined })
    } catch (error) {
      setProfileDetailsError(error instanceof Error ? error.message : 'Could not remove your banner.')
    } finally {
      setBannerUploading(false)
    }
  }

  const saveDisplayName = async () => {
    setDisplayNameSaving(true)
    setDisplayNameError('')
    try {
      await api.updateDisplayName(displayNameDraft)
      onDisplayNameSaved(displayNameDraft.trim())
      setEditingDisplayName(false)
    } catch (e: any) {
      setDisplayNameError(e.message || 'Failed to save')
    } finally {
      setDisplayNameSaving(false)
    }
  }

  const saveUsername = async () => {
    const clean = usernameDraft.trim().toLowerCase()
    if (!/^[a-z0-9_!]{3,20}$/.test(clean)) {
      setUsernameError('Use 3–20 lowercase letters, numbers, underscores, or exclamation points.')
      return
    }
    setUsernameSaving(true)
    setUsernameError('')
    try {
      const savedUsername = await api.updateUsername(clean)
      onUsernameSaved(savedUsername)
      setUsernameDraft(savedUsername)
      setEditingUsername(false)
    } catch (error) {
      setUsernameError(error instanceof Error ? error.message : 'Could not change your username.')
    } finally {
      setUsernameSaving(false)
    }
  }

  const saveProfileDetails = async () => {
    setProfileDetailsSaving(true)
    setProfileDetailsError('')
    try {
      await api.updateProfileDetails(bioDraft, bannerColorDraft)
      const details = { bio: bioDraft.trim(), bannerColor: bannerColorDraft }
      onProfileDetailsSaved(details)
      setProfileDetailsSaved(true)
      setTimeout(() => setProfileDetailsSaved(false), 2000)
    } catch (error) {
      setProfileDetailsError(error instanceof Error ? error.message : 'Could not save profile details.')
    } finally {
      setProfileDetailsSaving(false)
    }
  }

  const set = <K extends keyof UISettings>(key: K, val: UISettings[K]) =>
    setDraft((p) => ({ ...p, [key]: val }))
  const setVisualStyle = (visualStyle: UISettings['visualStyle']) => {
    setDraft(previous => visualStyle === 'classic'
      ? { ...previous, visualStyle, theme: 'dark', accentOverride: '' }
      : { ...previous, visualStyle })
  }
  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(settings)

  const saveAiKey = async () => {
    setAiKeyLoading(true)
    setAiKeyError('')
    try {
      await api.setAIKey(aiKey.trim())
      setAiKeySaved(true)
      setTimeout(() => setAiKeySaved(false), 2000)
    } catch (error) {
      setAiKeyError(error instanceof Error ? error.message : 'Could not save the Groq API key.')
    } finally {
      setAiKeyLoading(false)
    }
  }

  const saveOpenRouterKey = async () => {
    setOpenRouterKeyLoading(true)
    setOpenRouterKeyError('')
    try {
      await api.setOpenRouterKey(openRouterKey.trim())
      setOpenRouterKeySaved(true)
      setTimeout(() => setOpenRouterKeySaved(false), 2000)
    } catch (error) {
      setOpenRouterKeyError(error instanceof Error ? error.message : 'Could not save the OpenRouter API key.')
    } finally {
      setOpenRouterKeyLoading(false)
    }
  }

  const sections: { id: Section; label: string; danger?: boolean }[] = [
    { id: 'appearance', label: 'Appearance' },
    { id: 'messages', label: 'Messages' },
    { id: 'suggestions', label: 'Suggestions' },
    { id: 'account', label: 'Account' },
    ...(isAdmin ? [{ id: 'admin' as Section, label: 'Admin' }] : []),
    { id: 'danger', label: 'Delete account', danger: true },
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-3xl shadow-2xl flex flex-col overflow-hidden"
        style={{ maxHeight: '96vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-[var(--color-border)] flex-shrink-0">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-fg)]">Settings</h2>
            <p className="text-xs text-[var(--color-fg-muted)] mt-0.5">Manage your account and chat preferences</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] text-xl leading-none transition-colors"
          >×</button>
        </div>

        <div className="flex flex-col sm:flex-row flex-1 min-h-0">
          {/* Nav */}
          <nav className="w-full sm:w-44 border-b sm:border-b-0 sm:border-r border-[var(--color-border)] p-2 sm:p-3 flex-shrink-0 overflow-x-auto sm:overflow-y-auto flex flex-row sm:flex-col bg-[var(--color-bg)]/30">
            <div className="flex flex-row sm:block flex-none sm:flex-1">
              {sections.filter(s => !s.danger).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSection(s.id)}
                  className={`w-auto sm:w-full whitespace-nowrap text-left px-3 py-2.5 rounded-lg text-sm transition-colors mr-1 sm:mr-0 sm:mb-1 ${
                    section === s.id
                      ? 'bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                      : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]'
                  }`}
                >
                  <span className="font-medium">{s.label}</span>
                </button>
              ))}
            </div>
            <div className="ml-2 pl-2 border-l border-[var(--color-border)] sm:ml-0 sm:pl-0 sm:mt-2 sm:pt-2 sm:border-l-0 sm:border-t">
              {sections.filter(s => s.danger).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSection(s.id)}
                  className={`w-auto sm:w-full whitespace-nowrap text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    section === s.id
                      ? 'bg-red-500/15 text-red-400'
                      : 'text-red-400/60 hover:text-red-400 hover:bg-red-500/10'
                  }`}
                >
                  <span className="font-medium">{s.label}</span>
                </button>
              ))}
            </div>
          </nav>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-6">
            {/* ── Appearance ── */}
            {section === 'appearance' && (
              <>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] mb-3">Interface Style</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      onClick={() => setVisualStyle('glass')}
                      className={`rounded-xl border p-3 text-left transition-all ${draft.visualStyle !== 'classic' ? 'border-[var(--color-accent)] bg-[var(--color-surface-2)]' : 'border-[var(--color-border)] hover:bg-[var(--color-surface-2)]'}`}
                    >
                      <span className="block text-sm font-semibold text-[var(--color-fg)]">Liquid Glass</span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--color-fg-muted)]">Translucent layers, depth, glow, and fluid motion</span>
                    </button>
                    <button
                      onClick={() => setVisualStyle('classic')}
                      className={`rounded-xl border p-3 text-left transition-all ${draft.visualStyle === 'classic' ? 'border-[var(--color-accent)] bg-[var(--color-surface-2)]' : 'border-[var(--color-border)] hover:bg-[var(--color-surface-2)]'}`}
                    >
                      <span className="block text-sm font-semibold text-[var(--color-fg)]">Old SKOOLchat</span>
                      <span className="mt-1 block text-xs leading-relaxed text-[var(--color-fg-muted)]">The original solid dark SKOOLchat interface</span>
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] mb-3">Theme</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(Object.keys(THEMES) as UISettings['theme'][]).map((t) => {
                      const tv = THEMES[t]
                      return (
                        <button
                          key={t}
                          onClick={() => set('theme', t)}
                          className={`relative rounded-xl overflow-hidden aspect-video border-2 transition-all ${
                            draft.theme === t ? 'border-[var(--color-accent)] scale-105' : 'border-transparent hover:border-[var(--color-border)]'
                          }`}
                          title={THEME_LABELS[t]}
                        >
                          <div className="absolute inset-0" style={{ backgroundColor: tv.bg }}>
                            <div className="absolute top-1 left-1 right-1 bottom-3 rounded-lg" style={{ backgroundColor: tv.surface }}>
                              <div className="absolute top-1 left-1 right-1 h-1 rounded" style={{ backgroundColor: tv.surface2 }} />
                              <div className="absolute bottom-1 left-1 right-5 h-1 rounded" style={{ backgroundColor: tv.accent }} />
                            </div>
                          </div>
                          <div className="absolute bottom-0.5 inset-x-0 text-center text-[9px] font-bold" style={{ color: tv.fgMuted }}>
                            {THEME_LABELS[t]}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] mb-3">Accent Color</label>
                  <div className="flex flex-wrap gap-2 mb-2">
                    <button
                      onClick={() => set('accentOverride', '')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        !draft.accentOverride
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                          : 'border-[var(--color-border)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
                      }`}
                    >
                      Default
                    </button>
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        onClick={() => set('accentOverride', c)}
                        className="w-7 h-7 rounded-full border-2 transition-all hover:scale-110"
                        style={{
                          backgroundColor: c,
                          borderColor: draft.accentOverride === c ? c : 'transparent',
                          boxShadow: draft.accentOverride === c ? `0 0 0 2px var(--color-bg), 0 0 0 4px ${c}` : 'none',
                        }}
                      />
                    ))}
                    <label className="w-7 h-7 rounded-full border-2 border-dashed border-[var(--color-border)] hover:border-[var(--color-fg-muted)] cursor-pointer flex items-center justify-center text-[var(--color-fg-muted)] text-xs transition-colors">
                      +
                      <input
                        type="color"
                        className="sr-only"
                        value={draft.accentOverride || '#B3241F'}
                        onChange={(e) => set('accentOverride', e.target.value)}
                      />
                    </label>
                  </div>
                  {draft.accentOverride && (
                    <p className="text-xs text-[var(--color-fg-muted)]">Custom: {draft.accentOverride}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)] mb-3">Font Size</label>
                  <div className="flex gap-2">
                    {(['small', 'medium', 'large'] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => set('fontSize', f)}
                        className={`flex-1 py-2.5 rounded-xl border text-sm font-medium transition-all capitalize ${
                          draft.fontSize === f
                            ? 'border-[var(--color-accent)] bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                            : 'border-[var(--color-border)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
                        }`}
                        style={{ fontSize: f === 'small' ? 12 : f === 'large' ? 16 : 14 }}
                      >
                        {f === 'small' ? 'A' : f === 'large' ? 'A' : 'A'}
                        <span className="block text-[10px] mt-0.5">{f}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => { onSave(DEFAULT_SETTINGS); onClose() }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border)] py-2.5 text-xs font-medium text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] hover:bg-[var(--color-surface-2)] transition-colors"
                >
                  <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                  Reset appearance settings
                </button>
              </>
            )}

            {/* ── Messages ── */}
            {section === 'messages' && (
              <div className="space-y-5">
                <div>
                  <p className="text-base font-semibold text-[var(--color-fg)]">Message display</p>
                  <p className="mt-1 text-xs text-[var(--color-fg-muted)]">Choose how conversations appear in every channel.</p>
                </div>
                <div className="overflow-hidden rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                  <ToggleRow
                    label="Show avatars"
                    desc="Display profile pictures beside messages"
                    value={draft.showAvatars}
                    onChange={(v) => set('showAvatars', v)}
                  />
                  <ToggleRow
                    label="Compact messages"
                    desc="Reduce spacing for a denser conversation"
                    value={draft.compact}
                    onChange={(v) => set('compact', v)}
                  />
                  <ToggleRow
                    label="Message bubbles"
                    desc="Use a rounded chat-bubble layout"
                    value={draft.bubbles}
                    onChange={(v) => set('bubbles', v)}
                  />
                  <ToggleRow
                    label="Always show timestamps"
                    desc="Keep message times visible instead of showing them on hover"
                    value={draft.alwaysTimestamps}
                    onChange={(v) => set('alwaysTimestamps', v)}
                  />
                  <ToggleRow
                    label="Show every message header"
                    desc="Repeat the sender name and avatar on each message"
                    value={draft.noGrouping}
                    onChange={(v) => set('noGrouping', v)}
                  />
                  <ToggleRow
                    label="Animate new messages"
                    desc="Fade messages in as they arrive"
                    value={draft.animateMessages}
                    onChange={(v) => set('animateMessages', v)}
                  />
                </div>
              </div>
            )}

            {/* ── Suggestions ── */}
            {section === 'suggestions' && (
              <SuggestionRequests isOwner={isOwner} />
            )}

            {/* ── Account ── */}
            {section === 'account' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Profile</p>
                  <div className="rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                    <div className="p-3">
                      {editingDisplayName ? (
                        <div className="space-y-2">
                          <input
                            autoFocus
                            value={displayNameDraft}
                            onChange={e => setDisplayNameDraft(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') saveDisplayName(); if (e.key === 'Escape') setEditingDisplayName(false) }}
                            maxLength={32}
                            placeholder={username}
                            className="w-full rounded-lg border border-[var(--color-accent)] bg-[var(--color-surface-3)] px-3 py-2 text-sm text-[var(--color-fg)] outline-none"
                          />
                          {displayNameError && <p className="text-xs text-red-400">{displayNameError}</p>}
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => { setEditingDisplayName(false); setDisplayNameDraft(displayName) }}
                              className="rounded-lg px-3 py-1.5 text-xs text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={saveDisplayName}
                              disabled={displayNameSaving}
                              className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)] transition-colors disabled:opacity-50"
                            >
                              {displayNameSaving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[var(--color-fg-muted)]">Display name</p>
                            <p className="truncate text-sm font-medium text-[var(--color-fg)]">{displayName || username}</p>
                          </div>
                          <button
                            onClick={() => { setEditingDisplayName(true); setDisplayNameDraft(displayName) }}
                            className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)] transition-colors"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      {editingUsername ? (
                        <div className="space-y-2">
                          <div className="flex items-center rounded-lg border border-[var(--color-accent)] bg-[var(--color-surface-3)]">
                            <span className="pl-3 text-sm text-[var(--color-fg-muted)]">@</span>
                            <input
                              autoFocus
                              value={usernameDraft}
                              onChange={event => {
                                setUsernameDraft(event.target.value.toLowerCase())
                                setUsernameError('')
                              }}
                              onKeyDown={event => {
                                if (event.key === 'Enter') void saveUsername()
                                if (event.key === 'Escape') {
                                  setEditingUsername(false)
                                  setUsernameDraft(username)
                                  setUsernameError('')
                                }
                              }}
                              maxLength={20}
                              autoCapitalize="off"
                              autoCorrect="off"
                              spellCheck={false}
                              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-[var(--color-fg)] outline-none"
                            />
                          </div>
                          {usernameError && <p className="text-xs text-red-400">{usernameError}</p>}
                          <p className="text-[10px] leading-relaxed text-[var(--color-fg-dim)]">Changing your username also updates your existing SKOOLchat posts and SKOOLreals.</p>
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => {
                                setEditingUsername(false)
                                setUsernameDraft(username)
                                setUsernameError('')
                              }}
                              className="rounded-lg px-3 py-1.5 text-xs text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => void saveUsername()}
                              disabled={usernameSaving || usernameDraft.trim().toLowerCase() === username}
                              className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
                            >
                              {usernameSaving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[var(--color-fg-muted)]">Username</p>
                            <p className="truncate font-mono text-sm font-medium text-[var(--color-fg)]">@{username}</p>
                          </div>
                          <button
                            onClick={() => {
                              setEditingUsername(true)
                              setUsernameDraft(username)
                              setUsernameError('')
                            }}
                            className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)]"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      <UserIdLabel userId={userId} />
                    </div>
                    <button
                      onClick={() => { onClose(); onOpenAvatar() }}
                      className="w-full flex items-center gap-3 p-3 text-left hover:bg-[var(--color-surface-2)] transition-colors"
                    >
                      <svg className="size-5 text-[var(--color-fg-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M4 21a8 8 0 0 1 16 0" />
                      </svg>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--color-fg)]">Profile picture</p>
                        <p className="text-xs text-[var(--color-fg-muted)]">Photo, color, or emoji</p>
                      </div>
                      <span className="text-[var(--color-fg-dim)]" aria-hidden="true">›</span>
                    </button>
                    <div className="space-y-3 p-3">
                      <div>
                        <div className="flex items-center justify-between">
                          <p className="text-xs text-[var(--color-fg-muted)]">About me</p>
                          <span className="text-[10px] text-[var(--color-fg-dim)]">{bioDraft.length}/190</span>
                        </div>
                        <textarea
                          value={bioDraft}
                          onChange={event => { setBioDraft(event.target.value); setProfileDetailsSaved(false); setProfileDetailsError('') }}
                          maxLength={190}
                          rows={3}
                          placeholder="Tell people a little about yourself"
                          className="mt-2 w-full resize-none rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2 text-sm text-[var(--color-fg)] placeholder:text-[var(--color-fg-dim)] outline-none focus:border-[var(--color-accent)]"
                        />
                      </div>
                      <div>
                        <div className="mb-3 overflow-hidden rounded-xl border border-[var(--color-border)]">
                          <div
                            className="flex h-24 items-center justify-center bg-cover bg-center"
                            style={{
                              backgroundColor: bannerColorDraft,
                              backgroundImage: bannerUrlDraft ? `url("${bannerUrlDraft}")` : undefined,
                            }}
                          >
                            {!bannerUrlDraft && (
                              <span className="rounded-full bg-black/30 px-3 py-1 text-[10px] font-medium text-white/80">
                                Banner preview
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-3 bg-[var(--color-surface-2)] p-3">
                            <div>
                              <p className="text-xs font-medium text-[var(--color-fg)]">Custom banner</p>
                              <p className="text-[10px] text-[var(--color-fg-dim)]">Wide images work best · Max 8 MB</p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                              {bannerUrlDraft && (
                                <button
                                  onClick={() => void removeBanner()}
                                  disabled={bannerUploading}
                                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              )}
                              <button
                                onClick={() => bannerInputRef.current?.click()}
                                disabled={bannerUploading}
                                className="rounded-lg bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
                              >
                                {bannerUploading ? 'Uploading…' : bannerUrlDraft ? 'Replace' : 'Upload'}
                              </button>
                              <input
                                ref={bannerInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/gif,image/webp"
                                className="hidden"
                                onChange={uploadBanner}
                              />
                            </div>
                          </div>
                        </div>
                        <p className="text-xs text-[var(--color-fg-muted)]">Fallback banner color</p>
                        <div className="mt-2 flex items-center gap-2">
                          {PROFILE_COLORS.map(color => (
                            <button
                              key={color}
                              onClick={() => { setBannerColorDraft(color); setProfileDetailsSaved(false) }}
                              aria-label={`Use ${color} as profile banner color`}
                              className={`size-7 rounded-full transition-transform hover:scale-110 ${bannerColorDraft === color ? 'ring-2 ring-[var(--color-fg)] ring-offset-2 ring-offset-[var(--color-surface)]' : ''}`}
                              style={{ backgroundColor: color }}
                            />
                          ))}
                          <label className="size-7 rounded-full border border-dashed border-[var(--color-fg-muted)] text-[var(--color-fg-muted)] flex items-center justify-center cursor-pointer">
                            <span aria-hidden="true">+</span>
                            <input
                              type="color"
                              value={bannerColorDraft}
                              onChange={event => { setBannerColorDraft(event.target.value); setProfileDetailsSaved(false) }}
                              className="sr-only"
                              aria-label="Choose a custom banner color"
                            />
                          </label>
                        </div>
                      </div>
                      {profileDetailsError && <p className="text-xs text-red-400" role="alert">{profileDetailsError}</p>}
                      <div className="flex justify-end">
                        <button
                          onClick={saveProfileDetails}
                          disabled={profileDetailsSaving || (bioDraft.trim() === bio && bannerColorDraft === bannerColor)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-40 ${profileDetailsSaved ? 'bg-green-500' : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)]'}`}
                        >
                          {profileDetailsSaving ? 'Saving…' : profileDetailsSaved ? 'Saved' : 'Save profile'}
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="px-1 text-xs text-[var(--color-fg-dim)]">You can change your unique username at any time.</p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Login & security</p>
                  <div className="rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                    <div className="space-y-3 p-3">
                      <div>
                        <p className="text-sm font-medium text-[var(--color-fg)]">Email address</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-fg-muted)]">
                          Non-FHPS addresses must be verified. Valid numbered @fhps.net addresses are exempt.
                        </p>
                      </div>
                      <input
                        type="email"
                        value={emailDraft}
                        onChange={event => {
                          setEmailDraft(event.target.value)
                          setEmailError('')
                          setEmailMessage('')
                        }}
                        autoComplete="email"
                        placeholder="you@example.com"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2.5 text-sm text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
                      />
                      {emailError && <p className="text-xs text-red-400" role="alert">{emailError}</p>}
                      {emailMessage && <p className="text-xs text-green-400" role="status">{emailMessage}</p>}
                      <div className="flex justify-end">
                        <button
                          onClick={() => void changeEmail()}
                          disabled={emailSaving || !emailDraft.trim() || emailDraft.trim().toLowerCase() === accountEmail.toLowerCase()}
                          className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
                        >
                          {emailSaving ? 'Updating…' : 'Change email'}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-3 p-3">
                      <div>
                        <p className="text-sm font-medium text-[var(--color-fg)]">Password</p>
                        <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">Use at least 8 characters.</p>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="password"
                          value={newPassword}
                          onChange={event => {
                            setNewPassword(event.target.value)
                            setPasswordError('')
                            setPasswordMessage('')
                          }}
                          autoComplete="new-password"
                          placeholder="New password"
                          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2.5 text-sm text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
                        />
                        <input
                          type="password"
                          value={confirmPassword}
                          onChange={event => {
                            setConfirmPassword(event.target.value)
                            setPasswordError('')
                            setPasswordMessage('')
                          }}
                          onKeyDown={event => { if (event.key === 'Enter') void changePassword() }}
                          autoComplete="new-password"
                          placeholder="Confirm new password"
                          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2.5 text-sm text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
                        />
                      </div>
                      {passwordError && <p className="text-xs text-red-400" role="alert">{passwordError}</p>}
                      {passwordMessage && <p className="text-xs text-green-400" role="status">{passwordMessage}</p>}
                      <div className="flex justify-end">
                        <button
                          onClick={() => void changePassword()}
                          disabled={passwordSaving || !newPassword || !confirmPassword}
                          className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
                        >
                          {passwordSaving ? 'Updating…' : 'Change password'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Connections</p>
                  <div className="rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                    <div className="p-3">
                      <div className="flex items-center gap-3">
                        <DiscordIcon />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[var(--color-fg)]">Discord</p>
                          <p className="truncate text-xs text-[var(--color-fg-muted)]">{discordLinked ? discordEmail || 'Connected' : 'Not connected'}</p>
                        </div>
                        <button
                          onClick={discordLinked ? unlinkDiscord : linkDiscord}
                          disabled={discordLinking}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)] transition-colors disabled:opacity-50"
                        >
                          {discordLinking ? 'Working…' : discordLinked ? 'Disconnect' : 'Connect'}
                        </button>
                      </div>
                      {discordError && <p className="mt-2 text-xs text-red-400">{discordError}</p>}
                    </div>
                    <div className="p-3">
                      <div className="flex items-center gap-3">
                        <FigmaIcon />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[var(--color-fg)]">Figma</p>
                          <p className="truncate text-xs text-[var(--color-fg-muted)]">{epicLinked ? epicName || 'Connected' : 'Not connected'}</p>
                        </div>
                        <button
                          onClick={epicLinked ? unlinkFigma : linkEpic}
                          disabled={epicLinking}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)] transition-colors disabled:opacity-50"
                        >
                          {epicLinking ? 'Working…' : epicLinked ? 'Disconnect' : 'Connect'}
                        </button>
                      </div>
                      {epicError && <p className="mt-2 text-xs text-red-400">{epicError}</p>}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--color-fg-muted)]">Session</p>
                  <div className="rounded-xl border border-[var(--color-border)] p-3">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--color-fg)]">Signed in</p>
                        <p className="truncate text-xs font-mono text-[var(--color-fg-muted)]">@{username}</p>
                      </div>
                      <button
                        onClick={signOut}
                        disabled={signOutLoading}
                        className="rounded-lg px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                      >
                        {signOutLoading ? 'Logging out…' : 'Log out'}
                      </button>
                    </div>
                    {signOutError && <p className="mt-2 text-xs text-red-400" role="alert">{signOutError}</p>}
                  </div>
                </div>
              </div>
            )}

            {/* ── Danger ── */}
            {section === 'danger' && (
              <div className="space-y-5">
                <div>
                  <p className="text-base font-semibold text-[var(--color-fg)]">Delete account</p>
                  <p className="mt-1 text-xs text-[var(--color-fg-muted)]">Permanently remove your SKOOLchat profile.</p>
                </div>
                <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 space-y-4">
                  <div>
                    <p className="text-sm font-medium text-red-400">This action cannot be undone</p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-fg-muted)]">
                      Your login, linked services, profile, uploaded media, and messages will be permanently deleted.
                    </p>
                  </div>

                  {!deleteConfirm ? (
                    <button
                      onClick={() => setDeleteConfirm(true)}
                      className="rounded-lg border border-red-500/40 px-4 py-2 text-sm font-medium text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      Delete My Account
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-red-400">Are you absolutely sure?</p>
                      {deleteError && <p className="text-xs text-red-400">{deleteError}</p>}
                      <div className="flex gap-2">
                        <button
                          onClick={deleteAccount}
                          disabled={deleteLoading}
                          className="flex-1 rounded-lg bg-red-500 py-2 text-sm font-semibold text-white hover:bg-red-400 transition-colors disabled:opacity-50"
                        >
                          {deleteLoading ? 'Deleting…' : 'Yes, delete everything'}
                        </button>
                        <button
                          onClick={() => { setDeleteConfirm(false); setDeleteError('') }}
                          disabled={deleteLoading}
                          className="flex-1 rounded-lg border border-[var(--color-border)] py-2 text-sm text-[var(--color-fg-muted)] hover:text-[var(--color-fg)] transition-colors disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {section === 'admin' && isAdmin && (
              <div className="space-y-5">
                {isOwner && (
                  <div className="flex rounded-xl bg-[var(--color-surface-2)] p-1">
                    <button
                      onClick={() => setAdminView('ai')}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${adminView === 'ai' ? 'bg-[var(--color-surface)] text-[var(--color-fg)] shadow' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'}`}
                    >
                      SkoolAI
                    </button>
                    <button
                      onClick={() => setAdminView('reports')}
                      className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${adminView === 'reports' ? 'bg-[var(--color-surface)] text-[var(--color-fg)] shadow' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'}`}
                    >
                      Ban reports
                    </button>
                  </div>
                )}

                {!isOwner || adminView === 'ai' ? (
                  <div className="space-y-4">
                    <div>
                      <p className="text-base font-semibold text-[var(--color-fg)]">SkoolAI configuration</p>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--color-fg-muted)]">
                        Configure the shared providers available when someone sends a message to <span className="font-mono text-[var(--color-fg)]">@skoolai</span>.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--color-border)] p-4 space-y-3">
                      <div>
                        <p className="text-sm font-medium text-[var(--color-fg)]">Groq</p>
                        <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">Get a key at console.groq.com</p>
                      </div>
                      <input
                        type="password"
                        value={aiKey}
                        onChange={e => { setAiKey(e.target.value); setAiKeySaved(false); setAiKeyError('') }}
                        onKeyDown={e => { if (e.key === 'Enter') saveAiKey() }}
                        placeholder="gsk_..."
                        aria-label="Groq API key"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2.5 text-sm font-mono text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
                      />
                      {aiKeyError && <p className="text-xs text-red-400" role="alert">{aiKeyError}</p>}
                      <div className="flex justify-end gap-2">
                        {aiKey && (
                          <button
                            onClick={async () => { setAiKey(''); await api.setAIKey('').catch(() => {}) }}
                            className="rounded-lg px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          onClick={saveAiKey}
                          disabled={aiKeyLoading || !aiKey.trim()}
                          className={`rounded-lg px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50 ${aiKeySaved ? 'bg-green-500' : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)]'}`}
                        >
                          {aiKeyLoading ? 'Saving…' : aiKeySaved ? 'Saved' : 'Save key'}
                        </button>
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--color-border)] p-4 space-y-3">
                      <div>
                        <p className="text-sm font-medium text-[var(--color-fg)]">OpenRouter</p>
                        <p className="mt-0.5 text-xs text-[var(--color-fg-muted)]">Uses OpenRouter's free model router. Get a key at openrouter.ai/keys</p>
                      </div>
                      <input
                        type="password"
                        value={openRouterKey}
                        onChange={event => { setOpenRouterKey(event.target.value); setOpenRouterKeySaved(false); setOpenRouterKeyError('') }}
                        onKeyDown={event => { if (event.key === 'Enter') saveOpenRouterKey() }}
                        placeholder="sk-or-v1-..."
                        aria-label="OpenRouter API key"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-3)] px-3 py-2.5 text-sm font-mono text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]"
                      />
                      {openRouterKeyError && <p className="text-xs text-red-400" role="alert">{openRouterKeyError}</p>}
                      <div className="flex justify-end gap-2">
                        {openRouterKey && (
                          <button
                            onClick={async () => { setOpenRouterKey(''); await api.setOpenRouterKey('').catch(() => {}) }}
                            className="rounded-lg px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          onClick={saveOpenRouterKey}
                          disabled={openRouterKeyLoading || !openRouterKey.trim()}
                          className={`rounded-lg px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50 ${openRouterKeySaved ? 'bg-green-500' : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)]'}`}
                        >
                          {openRouterKeyLoading ? 'Saving…' : openRouterKeySaved ? 'Saved' : 'Save key'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : isOwner && adminView === 'reports' ? (
                  <div>
                    <BanRequests />
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {hasUnsavedChanges && (
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-[var(--color-border)] flex-shrink-0">
            <span className="mr-auto text-xs text-[var(--color-fg-muted)]">You have unsaved changes</span>
            <button
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-xs font-medium text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-fg)] transition-colors"
            >
              Discard
            </button>
            <button
              onClick={() => onSave(draft)}
              className="rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] transition-colors"
            >
              Save changes
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function FigmaIcon() {
  return (
    <svg width="14" height="20" viewBox="0 0 38 57" fill="none">
      <path d="M19 28.5A9.5 9.5 0 1 1 28.5 19 9.5 9.5 0 0 1 19 28.5z" fill="#1ABCFE"/>
      <path d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 0 1-19 0z" fill="#0ACF83"/>
      <path d="M19 0v19h9.5a9.5 9.5 0 0 0 0-19z" fill="#FF7262"/>
      <path d="M0 9.5a9.5 9.5 0 0 0 9.5 9.5H19V0H9.5A9.5 9.5 0 0 0 0 9.5z" fill="#F24E1E"/>
      <path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z" fill="#A259FF"/>
    </svg>
  )
}

function DiscordIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="#5865F2">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057c.002.022.015.04.03.052a19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
    </svg>
  )
}

function ToggleRow({ label, desc, value, onChange }: {
  label: string; desc: string; value: boolean; onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div>
        <p className="text-sm font-medium text-[var(--color-fg)]">{label}</p>
        <p className="text-xs text-[var(--color-fg-muted)] mt-0.5">{desc}</p>
      </div>
      <button
        onClick={() => onChange(!value)}
        className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${value ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-surface-3)]'}`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${value ? 'translate-x-5' : 'translate-x-0.5'}`}
        />
      </button>
    </div>
  )
}
