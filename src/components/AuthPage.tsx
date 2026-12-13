import { useEffect, useState } from 'react'
import { supabase, supabaseUrl } from '../lib/supabase'
import { FHPS_EMAIL_ERROR, isBlockedFhpsEmail } from '../lib/authRules'

type Mode = 'signin' | 'signup'

interface Props {
  initialError?: string
  onBackHome?: () => void
}

export default function AuthPage({ initialError = '', onBackHome }: Props) {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [useUsername, setUseUsername] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialError)
  const [notice, setNotice] = useState('')

  const oauthRedirect = () => {
    const returnPath = `${window.location.pathname}${window.location.search}`
    if (returnPath !== '/' && returnPath !== '/login') {
      sessionStorage.setItem('skoolchat_auth_return_path', returnPath)
    }
    return window.location.origin
  }

  useEffect(() => {
    if (initialError) setError(initialError)
  }, [initialError])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    if (!useUsername && isBlockedFhpsEmail(email)) {
      setError(FHPS_EMAIL_ERROR)
      return
    }
    setLoading(true)
    try {
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.')
        const response = await fetch(`${supabaseUrl}/functions/v1/server/make-server-b603fe12/account/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, redirect_to: window.location.origin }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error || 'Could not create your account.')
        if (result.verification_required) {
          setNotice('Check your inbox and verify your email before signing in.')
          setMode('signin')
          return
        } else {
          const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
          if (signInError) throw signInError
        }
      } else {
        let signInError: Error | null = null
        if (useUsername) {
          const { data: accountEmail, error: lookupError } = await supabase.rpc('skool_username_login_credentials', {
            p_username: email,
            p_password: password,
          })
          if (lookupError) {
            signInError = new Error('Username sign-in is not configured. Run migration 202610020039_repair_username_signin.sql in Supabase, then try again.')
          } else if (!accountEmail) {
            signInError = new Error('Incorrect username or password.')
          } else {
            const { error } = await supabase.auth.signInWithPassword({
              email: accountEmail,
              password,
            })
            signInError = error
          }
        } else {
          const { error } = await supabase.auth.signInWithPassword({ email, password })
          signInError = error
        }
        if (signInError) {
          if (useUsername) throw new Error(signInError.message || 'Incorrect username or password.')
          if (signInError.message.toLowerCase().includes('invalid login credentials') ||
              signInError.message.toLowerCase().includes('invalid credentials') ||
              signInError.message.toLowerCase().includes('wrong password')) {
            throw new Error('Incorrect email or password. Please try again.')
          }
          if (signInError.message.toLowerCase().includes('user not found') ||
              signInError.message.toLowerCase().includes('no user found')) {
            throw new Error('No account found with that email. Try creating an account instead.')
          }
          throw signInError
        }
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  const handleDiscord = async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'discord',
      options: { redirectTo: oauthRedirect() },
    })
  }

  const handleFigma = async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'figma' as any,
      options: { redirectTo: oauthRedirect() },
    })
  }

  return (
    <div className="size-full bg-bg flex items-center justify-center relative overflow-hidden">
      {/* Subtle background grid */}
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: 'linear-gradient(#F0EEE8 1px, transparent 1px), linear-gradient(90deg, #F0EEE8 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full bg-accent/5 blur-[120px] pointer-events-none" />

      {/* Card */}
      <div className="relative w-full max-w-[400px] mx-4">
        {onBackHome && (
          <button
            onClick={onBackHome}
            className="absolute -top-14 left-0 inline-flex items-center gap-2 text-xs text-fg-muted transition-colors hover:text-fg"
          >
            <span aria-hidden="true">←</span>
            Back to home
          </button>
        )}
        {/* Logo */}
        <div className="text-center mb-10">
          <div className="inline-flex items-baseline gap-0.5">
            <span className="text-4xl font-semibold tracking-tight text-fg">SKOOL</span>
            <span className="text-4xl font-semibold tracking-tight text-accent">chat</span>
          </div>
          <p className="text-xs text-fg-muted mt-2 tracking-wide">Your school. Your conversations.</p>
        </div>

        {/* Tab switcher */}
        <div className="flex bg-surface border border-border rounded-xl p-1 mb-6">
          {(['signin', 'signup'] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m)
                setUseUsername(false)
                setEmail('')
                setError('')
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                mode === m ? 'bg-surface-2 text-fg shadow-sm' : 'text-fg-muted hover:text-fg'
              }`}
            >
              {m === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-fg-muted uppercase tracking-widest mb-2">
              {mode === 'signin' && useUsername ? 'Username' : 'Email'}
            </label>
            <input
              type={mode === 'signin' && useUsername ? 'text' : 'email'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoCapitalize={mode === 'signin' && useUsername ? 'none' : undefined}
              spellCheck={mode === 'signin' && useUsername ? false : undefined}
              autoComplete={mode === 'signin' && useUsername ? 'username' : 'email'}
              placeholder={mode === 'signin' && useUsername ? 'your_username' : 'you@school.edu'}
              className="w-full bg-surface border border-border rounded-xl text-sm text-fg placeholder:text-fg-muted px-4 py-3 outline-none focus:border-fg-muted transition-colors"
            />
            {mode === 'signin' && (
              <button
                type="button"
                onClick={() => {
                  setUseUsername(current => !current)
                  setEmail('')
                  setError('')
                }}
                className="mt-2 text-[11px] text-fg-muted/70 transition-colors hover:text-fg-muted"
              >
                {useUsername ? 'Use email instead' : 'Use username instead'}
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-medium text-fg-muted uppercase tracking-widest mb-2">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder="••••••••"
              className="w-full bg-surface border border-border rounded-xl text-sm text-fg placeholder:text-fg-muted px-4 py-3 outline-none focus:border-fg-muted transition-colors"
            />
          </div>

          {error && (
            <div className="bg-accent/10 border border-accent/20 rounded-lg px-3 py-2.5">
              <p className="text-accent text-xs leading-relaxed">{error}</p>
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-green-500/20 bg-green-500/10 px-3 py-2.5">
              <p className="text-xs leading-relaxed text-green-400">{notice}</p>
            </div>
          )}

          {mode === 'signup' && (
            <div className="bg-surface-2 border border-border rounded-xl px-3 py-2.5">
              <p className="text-xs text-fg-muted leading-relaxed">
                Non-FHPS emails require inbox verification. Numbered <span className="text-fg">@fhps.net</span> addresses are verified automatically.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-accent hover:bg-accent-hover text-fg text-sm font-semibold py-3 rounded-xl transition-colors disabled:opacity-50 mt-1"
          >
            {loading
              ? <span className="inline-flex gap-1 items-center justify-center">
                  {[0,1,2].map(i => <span key={i} className="w-1 h-1 rounded-full bg-fg/60 animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />)}
                </span>
              : mode === 'signin' ? 'Sign in' : 'Create account'
            }
          </button>
        </form>

        {/* Divider */}
        <div className="flex items-center gap-3 my-5">
          <div className="flex-1 h-px bg-border" />
          <span className="text-[11px] text-fg-muted tracking-wider uppercase">or</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        {/* OAuth buttons */}
        <div className="space-y-2.5">
          <button
            onClick={handleDiscord}
            className="w-full flex items-center justify-center gap-3 border border-border hover:border-[#5865F2] bg-surface hover:bg-[#5865F2]/10 text-sm text-fg py-3 rounded-xl transition-all"
          >
            <DiscordIcon />
            Continue with Discord
          </button>

          <button
            onClick={handleFigma}
            className="w-full flex items-center justify-center gap-3 text-sm py-3 rounded-xl font-medium transition-all hover:opacity-90"
            style={{ backgroundColor: '#1e1e1e', color: '#fff' }}
          >
            <FigmaIcon />
            Continue with Figma
          </button>
        </div>

        <p className="text-center text-[11px] text-fg-muted mt-6 leading-relaxed">
          {mode === 'signin' ? "Don't have an account? " : 'Already have an account? '}
          <button
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin')
              setUseUsername(false)
              setEmail('')
              setError('')
            }}
            className="text-fg hover:text-accent transition-colors underline underline-offset-2"
          >
            {mode === 'signin' ? 'Create one' : 'Sign in'}
          </button>
        </p>
      </div>
    </div>
  )
}

function FigmaIcon() {
  return (
    <svg width="16" height="22" viewBox="0 0 38 57" fill="none">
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
    <svg width="18" height="18" viewBox="0 0 24 24" fill="#5865F2">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057c.002.022.015.04.03.052a19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
    </svg>
  )
}
