import { useState, useEffect } from 'react'
import { supabase } from './lib/supabase'
import { api, type Ban } from './lib/api'
import AuthPage from './components/AuthPage'
import HomePage from './components/HomePage'
import UsernameSetup from './components/UsernameSetup'
import ChatApp from './components/ChatApp'
import ChooseScreen from './components/ChooseScreen'
import SetupScreen from './components/SetupScreen'
import BannedNotice from './components/BannedNotice'
import SkoolOAuthConsent, { hasSkoolOAuthRequest } from './components/SkoolOAuthConsent'
import InvitePage, { getInviteCode } from './components/InvitePage'
import { FHPS_EMAIL_ERROR, isBlockedFhpsEmail, isFhpsEmail } from './lib/authRules'

type AppState = 'loading' | 'setup' | 'home' | 'auth' | 'username' | 'choose' | 'chat' | 'banned'
const WELCOME_SESSION_KEY = 'skoolchat_welcome_user'

export interface Profile {
  username: string
  userId: string
  isAdmin: boolean
  isOwner: boolean
  isVerified: boolean
  avatarColor?: string
  avatarEmoji?: string
  avatarUrl?: string
  displayName?: string
  bio?: string
  bannerColor?: string
  bannerUrl?: string
  createdAt?: string
  canBePinged?: boolean
  serverTag?: string
  serverTagColor?: string
  serverTagServerName?: string
}

export default function App() {
  const [state, setState] = useState<AppState>('loading')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [ban, setBan] = useState<Ban | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [chatMode, setChatMode] = useState<'chat' | 'ai'>('chat')
  const [authError, setAuthError] = useState('')
  const shouldOpenAuth = () =>
    window.location.pathname === '/login' || Boolean(getInviteCode()) || hasSkoolOAuthRequest()

  const checkProfile = async (showChoose = false) => {
    try {
      const { data: { user }, error } = await supabase.auth.getUser()
      if (error || !user) {
        await supabase.auth.signOut()
        setState(shouldOpenAuth() ? 'auth' : 'home')
        return
      }
      if (isBlockedFhpsEmail(user.email)) {
        setAuthError(FHPS_EMAIL_ERROR)
        await supabase.auth.signOut()
        setState('auth')
        return
      }
      if (!isFhpsEmail(user.email) && !user.email_confirmed_at) {
        setAuthError('Verify your email before signing in. Check your inbox for the confirmation link.')
        await supabase.auth.signOut()
        setState('auth')
        return
      }
      setAuthError('')
      const returnPath = sessionStorage.getItem('skoolchat_auth_return_path')
      if (returnPath && window.location.pathname === '/') {
        sessionStorage.removeItem('skoolchat_auth_return_path')
        window.history.replaceState({}, '', returnPath)
      } else if (!returnPath && window.location.pathname === '/login') {
        window.history.replaceState({}, '', '/')
      }
      setUserId(user.id)
      const shouldShowChoose = showChoose && sessionStorage.getItem(WELCOME_SESSION_KEY) !== user.id
      if (shouldShowChoose) sessionStorage.setItem(WELCOME_SESSION_KEY, user.id)
      const currentBan = await api.getBan(user.id)
      if (currentBan) { setBan(currentBan); setState('banned'); return }
      const result = await api.getMe()
      if (result.profile) {
        setProfile(result.profile)
        setState(current => current === 'choose' && !shouldShowChoose
          ? current
          : shouldShowChoose ? 'choose' : 'chat')
      } else {
        setState('username')
      }
    } catch {
      await supabase.auth.signOut()
      setState('auth')
    }
  }

  const init = async () => {
    setState('loading')
    const ready = await api.checkSetup()
    if (!ready) { setState('setup'); return }
    // Use getUser() not getSession() — validates token server-side
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setState(shouldOpenAuth() ? 'auth' : 'home'); return }
    checkProfile(false) // page reload → go straight to chat
  }

  useEffect(() => {
    init()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        sessionStorage.removeItem(WELCOME_SESSION_KEY)
        setState(shouldOpenAuth() ? 'auth' : 'home')
        setProfile(null)
        setBan(null)
        setUserId(null)
        return
      }
      if (event === 'SIGNED_IN') checkProfile(true)
      if (event === 'TOKEN_REFRESHED') checkProfile(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const handleHistoryChange = () => {
      if (window.location.pathname === '/login') {
        setState(current => current === 'home' ? 'auth' : current)
      } else if (window.location.pathname === '/') {
        setState(current => current === 'auth' ? 'home' : current)
      }
    }
    window.addEventListener('popstate', handleHistoryChange)
    return () => window.removeEventListener('popstate', handleHistoryChange)
  }, [])

  useEffect(() => {
    if (!userId) return
    let active = true
    const refreshBan = async () => {
      try {
        const currentBan = await api.getBan(userId)
        if (active && currentBan) { setBan(currentBan); setState('banned') }
      } catch {
        // A transient connection failure cannot clear an existing ban; RLS still enforces it.
      }
    }
    const channel = supabase.channel(`ban-status-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bans', filter: `user_id=eq.${userId}` }, () => void refreshBan())
      .subscribe(status => { if (status === 'SUBSCRIBED') void refreshBan() })
    const timer = window.setInterval(refreshBan, 10000)
    window.addEventListener('focus', refreshBan)
    void refreshBan()
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refreshBan); void supabase.removeChannel(channel) }
  }, [userId])

  const handleUsernameClaimed = (profile: { username: string; userId: string; isAdmin: boolean; isOwner: boolean; isVerified?: boolean }) => {
    sessionStorage.setItem(WELCOME_SESSION_KEY, profile.userId)
    setProfile({ ...profile, isVerified: profile.isVerified ?? false })
    setState('choose') // always show choose after first-time username setup
  }

  if (state === 'loading') {
    return (
      <div className="size-full flex items-center justify-center bg-bg">
        <div className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="w-1 h-1 rounded-full bg-accent animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />
          ))}
        </div>
      </div>
    )
  }

  if (ban) return <BannedNotice ban={ban} />
  if (state === 'setup') return <SetupScreen onDone={init} />
  if (state === 'home') return <HomePage onOpenWebApp={() => {
    window.history.pushState({}, '', '/login')
    setState('auth')
  }} />
  if (state === 'auth') return <AuthPage initialError={authError} onBackHome={getInviteCode() || hasSkoolOAuthRequest() ? undefined : () => {
    window.history.pushState({}, '', '/')
    setState('home')
  }} />
  if (state === 'username') return <UsernameSetup onClaimed={handleUsernameClaimed} />
  if (profile && getInviteCode()) return <InvitePage profile={profile} />
  if (profile && hasSkoolOAuthRequest()) return <SkoolOAuthConsent profile={profile} />
  if (state === 'choose' && profile) return <ChooseScreen profile={profile} onChoose={(mode) => { setChatMode(mode); setState('chat') }} />
  if (state === 'chat' && profile) return <ChatApp profile={profile} initialMode={chatMode} />
  return null
}
