import { useState, useRef } from 'react'
import { api } from '../lib/api'
import type { Profile } from '../App'
import { EMOJI_CHOICES } from '../lib/emojis'

const PRESET_COLORS = [
  '#B3241F', '#C0392B', '#E74C3C',
  '#E67E22', '#F39C12', '#F1C40F',
  '#27AE60', '#16A085', '#1ABC9C',
  '#2980B9', '#3498DB', '#8E44AD',
  '#9B59B6', '#D35400', '#7F8C8D',
  '#2C3E50', '#6C5CE7', '#00B894',
]

interface Props {
  profile: Profile
  onSave: (updated: { avatarColor?: string; avatarEmoji?: string; avatarUrl?: string }) => void
  onClose: () => void
}

type Tab = 'upload' | 'emoji'

export default function AvatarEditor({ profile, onSave, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(profile.avatarUrl ? 'upload' : 'emoji')
  const [color, setColor] = useState(profile.avatarColor || PRESET_COLORS[0])
  const [emoji, setEmoji] = useState(profile.avatarEmoji || '')
  const [previewUrl, setPreviewUrl] = useState<string | null>(profile.avatarUrl || null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const initials = profile.username.slice(0, 2).toUpperCase()

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { setError('Image must be under 5 MB'); return }
    setUploadFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setError('')
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      if (tab === 'upload' && uploadFile) {
        const url = await api.uploadAvatar(uploadFile)
        onSave({ avatarUrl: url, avatarColor: undefined, avatarEmoji: undefined })
      } else {
        await api.updateAvatar(color, emoji)
        onSave({ avatarColor: color, avatarEmoji: emoji, avatarUrl: undefined })
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-surface border border-border rounded-2xl w-full max-w-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-border">
          <h2 className="text-sm font-semibold text-fg">Edit profile picture</h2>
          <button onClick={onClose} className="text-fg-muted hover:text-fg text-xl leading-none transition-colors">×</button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border">
          <button
            onClick={() => setTab('upload')}
            className={`flex-1 text-xs font-medium py-2.5 transition-colors ${tab === 'upload' ? 'text-fg border-b-2 border-accent -mb-px' : 'text-fg-muted hover:text-fg'}`}
          >
            Upload photo
          </button>
          <button
            onClick={() => setTab('emoji')}
            className={`flex-1 text-xs font-medium py-2.5 transition-colors ${tab === 'emoji' ? 'text-fg border-b-2 border-accent -mb-px' : 'text-fg-muted hover:text-fg'}`}
          >
            Color & emoji
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Preview */}
          <div className="flex justify-center">
            {tab === 'upload' && previewUrl ? (
              <img src={previewUrl} alt="preview" className="w-20 h-20 rounded-full object-cover shadow-lg" />
            ) : tab === 'upload' ? (
              <div className="w-20 h-20 rounded-full bg-surface-2 border-2 border-dashed border-border flex items-center justify-center text-fg-muted text-2xl">
                📷
              </div>
            ) : (
              <div
                className="w-20 h-20 rounded-full flex items-center justify-center text-3xl font-semibold shadow-lg transition-all"
                style={{ backgroundColor: color, color: '#F0EEE8' }}
              >
                {emoji || initials}
              </div>
            )}
          </div>

          {tab === 'upload' ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full border border-border hover:border-fg-muted rounded-xl py-3 text-sm text-fg-muted hover:text-fg transition-colors flex items-center justify-center gap-2"
              >
                <span>📁</span>
                {uploadFile ? uploadFile.name : 'Choose image from device'}
              </button>
              <p className="text-[11px] text-fg-dim mt-2 text-center">PNG, JPG, GIF, WebP · Max 5 MB</p>
            </div>
          ) : (
            <>
              {/* Color picker */}
              <div>
                <p className="text-[11px] font-medium text-fg-muted uppercase tracking-widest mb-2.5">Background color</p>
                <div className="grid grid-cols-9 gap-1.5">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setColor(c)}
                      className="w-full aspect-square rounded-lg transition-transform hover:scale-110 ring-offset-surface ring-offset-1"
                      style={{
                        backgroundColor: c,
                        boxShadow: color === c ? `0 0 0 2px ${c}, 0 0 0 3px #F0EEE8` : 'none',
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Emoji picker */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <p className="text-[11px] font-medium text-fg-muted uppercase tracking-widest">Emoji (optional)</p>
                  {emoji && (
                    <button onClick={() => setEmoji('')} className="text-[11px] text-fg-muted hover:text-accent transition-colors">
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid max-h-36 grid-cols-10 gap-1 overflow-y-auto pr-1">
                  {EMOJI_CHOICES.map((e) => (
                    <button
                      key={e}
                      onClick={() => setEmoji(emoji === e ? '' : e)}
                      className={`text-xl p-1 rounded-lg transition-colors ${emoji === e ? 'bg-surface-2 ring-1 ring-border' : 'hover:bg-surface-2'}`}
                    >
                      {e}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {error && <p className="text-xs text-accent">{error}</p>}
        </div>

        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onClose} className="flex-1 border border-border hover:border-fg-muted text-fg-muted hover:text-fg text-sm py-2.5 rounded-xl transition-colors">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || (tab === 'upload' && !uploadFile && !previewUrl)}
            className="flex-1 bg-accent hover:bg-accent-hover text-fg text-sm font-semibold py-2.5 rounded-xl transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
