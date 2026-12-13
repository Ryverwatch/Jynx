export interface UISettings {
  theme: 'dark' | 'light' | 'midnight' | 'forest' | 'ocean' | 'neon' | 'mocha' | 'rose'
  visualStyle: 'glass' | 'classic'
  fontSize: 'small' | 'medium' | 'large'
  compact: boolean
  bubbles: boolean
  showAvatars: boolean
  alwaysTimestamps: boolean
  noGrouping: boolean
  animateMessages: boolean
  accentOverride: string // empty = use theme default
}

export const DEFAULT_SETTINGS: UISettings = {
  theme: 'dark',
  visualStyle: 'glass',
  fontSize: 'medium',
  compact: false,
  bubbles: false,
  showAvatars: true,
  alwaysTimestamps: false,
  noGrouping: false,
  animateMessages: true,
  accentOverride: '',
}

interface ThemeVars {
  bg: string; surface: string; surface2: string; surface3: string
  fg: string; fgMuted: string; fgDim: string
  accent: string; accentHover: string; border: string
}

export const THEMES: Record<UISettings['theme'], ThemeVars> = {
  dark: {
    bg: '#0A0A0B', surface: '#111113', surface2: '#18181B', surface3: '#1E1E21',
    fg: '#F0EEE8', fgMuted: '#7A7876', fgDim: '#5A5856',
    accent: '#B3241F', accentHover: '#D42B25', border: '#1E1E21',
  },
  light: {
    bg: '#F2F0EC', surface: '#FFFFFF', surface2: '#ECEAE6', surface3: '#E0DEDB',
    fg: '#1A1816', fgMuted: '#5A5856', fgDim: '#9A9896',
    accent: '#B3241F', accentHover: '#D42B25', border: '#D5D0CC',
  },
  midnight: {
    bg: '#0D0F1A', surface: '#141625', surface2: '#1C1F35', surface3: '#252848',
    fg: '#E8EAF8', fgMuted: '#8890C0', fgDim: '#5560A0',
    accent: '#7C8DFF', accentHover: '#6070EE', border: '#252848',
  },
  forest: {
    bg: '#0D1510', surface: '#141E17', surface2: '#1C2A20', surface3: '#243530',
    fg: '#E0EAD2', fgMuted: '#80A070', fgDim: '#506045',
    accent: '#5EC05A', accentHover: '#4AAA46', border: '#1C3020',
  },
  ocean: {
    bg: '#0A1220', surface: '#101C30', surface2: '#162440', surface3: '#1E3050',
    fg: '#D0E8F8', fgMuted: '#7099C0', fgDim: '#405878',
    accent: '#38B8E8', accentHover: '#28A0CC', border: '#1A2E48',
  },
  neon: {
    bg: '#080810', surface: '#0E0E1E', surface2: '#141428', surface3: '#1A1A38',
    fg: '#F0F0FF', fgMuted: '#9090C0', fgDim: '#5050A0',
    accent: '#FF10F0', accentHover: '#E000D0', border: '#1E1E40',
  },
  mocha: {
    bg: '#100C08', surface: '#1A1410', surface2: '#231C16', surface3: '#2E251C',
    fg: '#EDE0D0', fgMuted: '#907060', fgDim: '#604840',
    accent: '#D4845A', accentHover: '#C07040', border: '#2E251C',
  },
  rose: {
    bg: '#0F080A', surface: '#1A1015', surface2: '#241820', surface3: '#30202A',
    fg: '#F5E8EE', fgMuted: '#A07090', fgDim: '#704060',
    accent: '#E86090', accentHover: '#D04878', border: '#301825',
  },
}

export const THEME_LABELS: Record<UISettings['theme'], string> = {
  dark: 'Dark', light: 'Light', midnight: 'Midnight',
  forest: 'Forest', ocean: 'Ocean', neon: 'Neon', mocha: 'Mocha', rose: 'Rose',
}

export function loadSettings(userId: string): UISettings {
  try {
    const raw = localStorage.getItem(`skoolchat_settings_${userId}`)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch { return DEFAULT_SETTINGS }
}

export function saveSettings(userId: string, settings: UISettings): void {
  localStorage.setItem(`skoolchat_settings_${userId}`, JSON.stringify(settings))
}

export function applySettings(settings: UISettings): void {
  const t = THEMES[settings.theme]
  const r = document.documentElement
  const isGlass = settings.visualStyle !== 'classic'
  const withAlpha = (hex: string, alpha: number) => {
    const value = hex.replace('#', '')
    const normalized = value.length === 3 ? value.split('').map(char => char + char).join('') : value
    const number = Number.parseInt(normalized, 16)
    return `rgba(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255}, ${alpha})`
  }
  r.dataset.uiStyle = isGlass ? 'glass' : 'classic'
  r.style.setProperty('--color-bg', isGlass ? withAlpha(t.bg, 0.72) : t.bg)
  r.style.setProperty('--color-surface', isGlass ? withAlpha(t.surface, 0.62) : t.surface)
  r.style.setProperty('--color-surface-2', isGlass ? withAlpha(t.surface2, 0.58) : t.surface2)
  r.style.setProperty('--color-surface-3', isGlass ? withAlpha(t.surface3, 0.68) : t.surface3)
  r.style.setProperty('--color-fg', t.fg)
  r.style.setProperty('--color-fg-muted', t.fgMuted)
  r.style.setProperty('--color-fg-dim', t.fgDim)
  r.style.setProperty('--color-accent', settings.accentOverride || t.accent)
  r.style.setProperty('--color-accent-hover', settings.accentOverride || t.accentHover)
  r.style.setProperty('--color-border', isGlass ? withAlpha(t.fg, settings.theme === 'light' ? 0.16 : 0.12) : t.border)
  r.style.setProperty('--glass-glow', withAlpha(settings.accentOverride || t.accent, 0.2))
  localStorage.setItem('skoolchat_visual_style', isGlass ? 'glass' : 'classic')
  // Body bg for full-page coverage
  document.body.style.backgroundColor = isGlass ? '#07080D' : t.bg
  document.body.style.color = t.fg
}
