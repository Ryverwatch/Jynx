import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

interface Participant {
  userId: string
  username: string
  displayName?: string
  videoEnabled?: boolean
}

type AvatarEntry = { color?: string; emoji?: string; url?: string; displayName?: string }

interface Props {
  profile: { username: string; userId: string; displayName?: string; avatarColor?: string; avatarEmoji?: string; avatarUrl?: string }
  channelId: string
  channelName: string
  serverId: string
  serverName: string
  muted: boolean
  avatarCache?: Record<string, AvatarEntry>
  onMutedChange: (muted: boolean) => void
  onLeave: () => void
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  // Free TURN relay — allows connections across NAT/firewalls
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turns:openrelay.metered.ca:443',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: [
      'turn:a.relay.metered.ca:80',
      'turn:a.relay.metered.ca:443',
      'turns:a.relay.metered.ca:443',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
]

function microphoneBlockedByHost() {
  const policyDocument = document as Document & {
    permissionsPolicy?: { allowsFeature: (feature: string) => boolean }
    featurePolicy?: { allowsFeature: (feature: string) => boolean }
  }
  const policy = policyDocument.permissionsPolicy || policyDocument.featurePolicy
  return policy?.allowsFeature('microphone') === false
}

// ── RemoteVideo: isolated component so each remote stream gets its own stable ref/effect ──
function RemoteVideo({
  stream, label, speaking,
}: { stream: MediaStream; label: string; speaking: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    el.play().catch(() => {})
    return () => { el.srcObject = null }
  }, [stream])

  return (
    <div className="relative rounded-lg overflow-hidden bg-black aspect-video">
      <video ref={ref} autoPlay playsInline muted className="w-full h-full object-cover" />
      <div className={`absolute inset-0 border-2 rounded-lg pointer-events-none transition-colors ${speaking ? 'border-green-500' : 'border-transparent'}`} />
      <div className="absolute bottom-1 left-2 text-[10px] text-white/80 font-medium drop-shadow">{label}</div>
    </div>
  )
}

function LocalVideo({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (stream) {
      el.srcObject = stream
      el.play().catch(() => {})
    } else {
      el.srcObject = null
    }
  }, [stream])

  return <video ref={ref} autoPlay muted playsInline className="w-full h-full object-cover" />
}

function avatarHue(name: string) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  return h
}

function VCAvatar({ userId, username, av, size = 48, ring = false }: {
  userId: string; username: string; av: AvatarEntry; size?: number; ring?: boolean
}) {
  const hue = avatarHue(username)
  const ringClass = ring ? 'ring-2 ring-green-500' : 'ring-2 ring-transparent'
  if (av.url) {
    return (
      <img
        src={av.url}
        alt={username}
        loading="lazy"
        decoding="async"
        className={`rounded-full object-cover flex-shrink-0 ${ringClass}`}
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <div
      className={`rounded-full flex items-center justify-center font-semibold flex-shrink-0 ${ringClass}`}
      style={{
        width: size, height: size,
        backgroundColor: av.color ?? `hsl(${hue}, 35%, 28%)`,
        color: `hsl(${hue}, 55%, 72%)`,
        fontSize: size * 0.35,
      }}
    >
      {av.emoji ?? username.slice(0, 2).toUpperCase()}
    </div>
  )
}

export default function VoiceChannel({
  profile,
  channelId,
  channelName,
  serverId,
  serverName,
  muted,
  avatarCache = {},
  onMutedChange,
  onLeave,
}: Props) {
  const getAv = (p: Participant): AvatarEntry =>
    p.userId === profile.userId
      ? { color: profile.avatarColor, emoji: profile.avatarEmoji, url: profile.avatarUrl }
      : avatarCache[p.userId] ?? {}
  const [participants, setParticipants] = useState<Participant[]>([])
  const [videoEnabled, setVideoEnabled] = useState(false)
  const [screenSharing, setScreenSharing] = useState(false)
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null)
  // Map of userId → MediaStream for remote video
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Map<string, MediaStream>>(new Map())
  const [speaking, setSpeaking] = useState(false)
  const [speakingUsers, setSpeakingUsers] = useState<Set<string>>(new Set())
  const [micError, setMicError] = useState('')
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([])
  const [selectedMicId, setSelectedMicId] = useState(() => localStorage.getItem('skoolchat_microphone_id') || '')
  const [pendingMicId, setPendingMicId] = useState(() => localStorage.getItem('skoolchat_microphone_id') || '')
  const [micPickerOpen, setMicPickerOpen] = useState(false)
  const [micRetryVersion, setMicRetryVersion] = useState(0)
  const [camError, setCamError] = useState('')
  const [connecting, setConnecting] = useState(true)

  const localStream = useRef<MediaStream | null>(null)
  const peers = useRef<Map<string, RTCPeerConnection>>(new Map())
  const videoSenders = useRef<Map<string, RTCRtpSender>>(new Map())
  const audioEls = useRef<Map<string, HTMLAudioElement>>(new Map())
  // ICE candidates that arrived before remote description was set — drained after setRemoteDescription
  const candidateQueue = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())
  // Track which peers are currently processing an offer to prevent collisions
  const makingOffer = useRef<Set<string>>(new Set())
  const realtimeChannel = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const speakingInterval = useRef<ReturnType<typeof setInterval> | null>(null)
  const mutedRef = useRef(muted)

  const myDisplayName = profile.displayName || profile.username

  const isSpeaking = (userId: string) =>
    userId === profile.userId ? speaking && !muted : speakingUsers.has(userId)

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    let active = true
    const refresh = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        if (active) setAudioInputs(devices.filter(device => device.kind === 'audioinput'))
      } catch {}
    }
    void refresh()
    navigator.mediaDevices.addEventListener?.('devicechange', refresh)
    return () => {
      active = false
      navigator.mediaDevices.removeEventListener?.('devicechange', refresh)
    }
  }, [])

  useEffect(() => {
    mutedRef.current = muted
    localStream.current?.getAudioTracks().forEach(track => { track.enabled = !muted })
  }, [muted])

  useEffect(() => {
    let dead = false

    const send = (to: string, payload: Record<string, unknown>) => {
      realtimeChannel.current?.send({
        type: 'broadcast',
        event: 'signal',
        payload: { to, from: profile.userId, ...payload },
      })
    }

    const drainCandidates = async (remoteId: string) => {
      const pc = peers.current.get(remoteId)
      if (!pc) return
      const queue = candidateQueue.current.get(remoteId) ?? []
      candidateQueue.current.delete(remoteId)
      for (const c of queue) {
        try { await pc.addIceCandidate(new RTCIceCandidate(c)) } catch {}
      }
    }

    const getOrCreate = (remoteId: string): RTCPeerConnection => {
      if (peers.current.has(remoteId)) return peers.current.get(remoteId)!

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })

      // Keep audio and video in one peer connection, with a permanent video
      // transceiver. Camera toggles can then replace its track without
      // renegotiating (and without interrupting the microphone).
      const stream = localStream.current
      stream?.getAudioTracks().forEach(track => pc.addTrack(track, stream))
      const videoTrack = stream?.getVideoTracks()[0]
      const videoTransceiver = videoTrack
        ? pc.addTransceiver(videoTrack, { direction: 'sendrecv', streams: [stream!] })
        : pc.addTransceiver('video', { direction: 'sendrecv' })
      videoSenders.current.set(remoteId, videoTransceiver.sender)

      pc.onicecandidate = ({ candidate }) => {
        if (candidate) send(remoteId, { type: 'candidate', candidate: candidate.toJSON() })
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setTimeout(() => { if (!dead && pc.connectionState !== 'connected') pc.restartIce() }, 2000)
        }
      }

      pc.onnegotiationneeded = async () => {
        // Triggered by addTrack / removeTrack — we handle renegotiation explicitly, so ignore here
        // to avoid double-offers. makeOffer() is called manually where needed.
      }

      pc.ontrack = ({ track }) => {
        if (dead) return
        // Always isolate into a single-track stream so audio and video elements
        // never share the same MediaStream (which causes browser autoplay conflicts).
        const isolated = new MediaStream([track])

        if (track.kind === 'audio') {
          let el = audioEls.current.get(remoteId)
          if (!el) {
            el = document.createElement('audio')
            el.autoplay = true
            el.style.display = 'none'
            document.body.appendChild(el)
            audioEls.current.set(remoteId, el)
            try {
              const ctx = new AudioContext()
              const src = ctx.createMediaStreamSource(isolated)
              const an = ctx.createAnalyser()
              an.fftSize = 512
              src.connect(an)
              const buf = new Uint8Array(an.frequencyBinCount)
              const poll = setInterval(() => {
                if (dead) { clearInterval(poll); ctx.close(); return }
                an.getByteFrequencyData(buf)
                const avg = buf.reduce((a, b) => a + b, 0) / buf.length
                setSpeakingUsers(prev => {
                  const next = new Set(prev)
                  if (avg > 12) next.add(remoteId); else next.delete(remoteId)
                  return next
                })
              }, 100)
            } catch {}
          }
          el.srcObject = isolated
          el.play().catch(() => {})
        } else if (track.kind === 'video') {
          let muteTimer: ReturnType<typeof setTimeout> | null = null
          const showVideo = () => {
            if (muteTimer) clearTimeout(muteTimer)
            if (dead || track.readyState === 'ended') return
            setRemoteVideoStreams(prev => { const m = new Map(prev); m.set(remoteId, isolated); return m })
            setParticipants(prev => prev.map(p => p.userId === remoteId ? { ...p, videoEnabled: true } : p))
          }
          const hideVideo = () => {
            setRemoteVideoStreams(prev => {
              if (prev.get(remoteId)?.getVideoTracks()[0]?.id !== track.id) return prev
              const m = new Map(prev)
              m.delete(remoteId)
              return m
            })
            setParticipants(prev => prev.map(p => p.userId === remoteId ? { ...p, videoEnabled: false } : p))
          }
          track.onunmute = showVideo
          track.onmute = () => {
            if (muteTimer) clearTimeout(muteTimer)
            muteTimer = setTimeout(hideVideo, 500)
          }
          track.onended = () => {
            if (muteTimer) clearTimeout(muteTimer)
            hideVideo()
          }
          if (!track.muted) showVideo()
        }
      }

      peers.current.set(remoteId, pc)
      return pc
    }

    const closePC = (remoteId: string) => {
      peers.current.get(remoteId)?.close()
      peers.current.delete(remoteId)
      videoSenders.current.delete(remoteId)
      candidateQueue.current.delete(remoteId)
      makingOffer.current.delete(remoteId)
      const audio = audioEls.current.get(remoteId)
      if (audio) { audio.pause(); audio.srcObject = null; audio.remove(); audioEls.current.delete(remoteId) }
      setRemoteVideoStreams(prev => { const m = new Map(prev); m.delete(remoteId); return m })
      setSpeakingUsers(prev => { const n = new Set(prev); n.delete(remoteId); return n })
      setParticipants(prev => prev.filter(p => p.userId !== remoteId))
    }

    const makeOffer = async (remoteId: string) => {
      if (makingOffer.current.has(remoteId)) return
      makingOffer.current.add(remoteId)
      const pc = getOrCreate(remoteId)
      try {
        const offer = await pc.createOffer()
        if (pc.signalingState !== 'stable') { makingOffer.current.delete(remoteId); return }
        await pc.setLocalDescription(offer)
        send(remoteId, { type: 'offer', sdp: pc.localDescription })
      } catch {}
      makingOffer.current.delete(remoteId)
    }

    const handleSignal = async (payload: any) => {
      if (payload.to !== profile.userId) return
      const { from, type } = payload

      if (type === 'offer') {
        const pc = getOrCreate(from)
        // Collision: if we're also making an offer, the peer with the lower userId is "polite" and backs off
        const polite = profile.userId < from
        const collision = makingOffer.current.has(from) || pc.signalingState !== 'stable'
        if (collision && !polite) return // impolite: ignore
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
          await drainCandidates(from)
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)
          send(from, { type: 'answer', sdp: pc.localDescription })
        } catch {}
      } else if (type === 'answer') {
        const pc = peers.current.get(from)
        if (!pc || pc.signalingState === 'stable') return
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
          await drainCandidates(from)
        } catch {}
      } else if (type === 'candidate') {
        const pc = peers.current.get(from)
        if (!pc || !pc.remoteDescription) {
          // Queue — remote description not set yet
          if (!candidateQueue.current.has(from)) candidateQueue.current.set(from, [])
          candidateQueue.current.get(from)!.push(payload.candidate)
        } else {
          try { await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)) } catch {}
        }
      }
    }

    const start = async () => {
      // Get microphone
      if (microphoneBlockedByHost()) {
        setMicError('The embedded Make preview blocks microphone access. Open the standalone preview to test voice before publishing.')
        setConnecting(false)
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
          video: false,
        })
        if (dead) { stream.getTracks().forEach(t => t.stop()); return }
        stream.getAudioTracks().forEach(track => { track.enabled = !mutedRef.current })
        localStream.current = stream
        setMicError('')
        try {
          const devices = await navigator.mediaDevices.enumerateDevices()
          if (!dead) setAudioInputs(devices.filter(device => device.kind === 'audioinput'))
        } catch {}

        // Local speaking detection
        try {
          const ctx = new AudioContext()
          const an = ctx.createAnalyser()
          an.fftSize = 512
          ctx.createMediaStreamSource(stream).connect(an)
          const buf = new Uint8Array(an.frequencyBinCount)
          speakingInterval.current = setInterval(() => {
            an.getByteFrequencyData(buf)
            const avg = buf.reduce((a, b) => a + b, 0) / buf.length
            setSpeaking(avg > 12)
          }, 100)
        } catch {}
      } catch (error) {
        if (!dead) {
          const message = error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow access, then try again.'
            : error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'OverconstrainedError')
              ? 'That microphone is unavailable. Choose another input.'
              : 'The selected microphone could not start. Choose another input.'
          setMicError(message)
          setConnecting(false)
          try {
            const devices = await navigator.mediaDevices.enumerateDevices()
            if (!dead) setAudioInputs(devices.filter(device => device.kind === 'audioinput'))
          } catch {}
        }
        return
      }

      // IDs keep rooms isolated when different servers use the same channel name.
      const ch = supabase.channel(`voice:${serverId}:${channelId}`, {
        config: { broadcast: { self: false }, presence: { key: profile.userId } },
      })
      realtimeChannel.current = ch

      ch
        .on('presence', { event: 'sync' }, () => {
          if (dead) return
          const state = ch.presenceState<Participant>()
          const list: Participant[] = []
          const seen = new Set<string>()
          for (const presences of Object.values(state)) {
            for (const p of presences as any[]) {
              if (!seen.has(p.userId)) {
                seen.add(p.userId)
                list.push({ userId: p.userId, username: p.username, displayName: p.displayName, videoEnabled: p.videoEnabled })
              }
            }
          }
          setParticipants(list)
        })
        .on('presence', { event: 'join' }, ({ newPresences }) => {
          if (dead) return
          for (const p of newPresences as any[]) {
            if (p.userId !== profile.userId) makeOffer(p.userId)
          }
        })
        .on('presence', { event: 'leave' }, ({ leftPresences }) => {
          if (dead) return
          for (const p of leftPresences as any[]) closePC(p.userId)
        })
        .on('broadcast', { event: 'signal' }, ({ payload }) => {
          if (!dead) handleSignal(payload)
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && !dead) {
            await ch.track({
              userId: profile.userId,
              username: profile.username,
              displayName: myDisplayName,
              videoEnabled: false,
            })
            setConnecting(false)
          }
        })
    }

    start()

    return () => {
      dead = true
      if (speakingInterval.current) clearInterval(speakingInterval.current)
      localStream.current?.getTracks().forEach(t => t.stop())
      ;[...peers.current.keys()].forEach(id => closePC(id))
      audioEls.current.forEach(el => { el.pause(); el.srcObject = null; el.remove() })
      audioEls.current.clear()
      const ch = realtimeChannel.current
      if (ch) ch.untrack().finally(() => supabase.removeChannel(ch))
    }
  }, [channelId, serverId, profile.userId, profile.username, myDisplayName, selectedMicId, micRetryVersion])

  const applyMicrophone = () => {
    if (pendingMicId) localStorage.setItem('skoolchat_microphone_id', pendingMicId)
    else localStorage.removeItem('skoolchat_microphone_id')
    setMicError('')
    setConnecting(true)
    setMicPickerOpen(false)
    if (pendingMicId === selectedMicId) setMicRetryVersion(version => version + 1)
    else setSelectedMicId(pendingMicId)
  }

  const toggleMute = () => {
    onMutedChange(!muted)
  }

  const toggleCamera = async () => {
    if (videoEnabled) {
      // Replace only the video track. The audio sender and peer connection stay untouched.
      await Promise.all([...videoSenders.current.values()].map(sender =>
        sender.replaceTrack(null).catch(() => {})
      ))
      localStream.current?.getVideoTracks().forEach(track => {
        track.onended = null
        track.stop()
        localStream.current?.removeTrack(track)
      })
      setLocalVideoStream(null)
      setVideoEnabled(false)
      setScreenSharing(false)

      realtimeChannel.current?.track({ userId: profile.userId, username: profile.username, displayName: myDisplayName, videoEnabled: false })
    } else {
      setCamError('')
      try {
        const vs = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
            facingMode: 'user',
          },
        })
        const vt = vs.getVideoTracks()[0]
        if (!vt) return

        localStream.current?.addTrack(vt)
        setLocalVideoStream(new MediaStream([vt]))

        await Promise.all([...videoSenders.current.values()].map(sender =>
          sender.replaceTrack(vt)
        ))
        setVideoEnabled(true)
        setScreenSharing(false)
        realtimeChannel.current?.track({ userId: profile.userId, username: profile.username, displayName: myDisplayName, videoEnabled: true })
        vt.onended = () => {
          localStream.current?.removeTrack(vt)
          void Promise.all([...videoSenders.current.values()].map(sender =>
            sender.replaceTrack(null).catch(() => {})
          ))
          setLocalVideoStream(null)
          setVideoEnabled(false)
          setScreenSharing(false)
          realtimeChannel.current?.track({ userId: profile.userId, username: profile.username, displayName: myDisplayName, videoEnabled: false })
        }
      } catch (error) {
        await Promise.all([...videoSenders.current.values()].map(sender =>
          sender.replaceTrack(null).catch(() => {})
        ))
        localStream.current?.getVideoTracks().forEach(track => {
          track.stop()
          localStream.current?.removeTrack(track)
        })
        setLocalVideoStream(null)
        setVideoEnabled(false)
        setScreenSharing(false)
        setCamError(error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Camera access denied'
          : 'Camera could not start')
      }
    }
  }

  const toggleScreenShare = async () => {
    if (screenSharing) {
      await toggleCamera()
      return
    }
    setCamError('')
    try {
      if (videoEnabled) {
        await Promise.all([...videoSenders.current.values()].map(sender => sender.replaceTrack(null).catch(() => {})))
        localStream.current?.getVideoTracks().forEach(track => {
          track.onended = null
          track.stop()
          localStream.current?.removeTrack(track)
        })
      }
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 20, max: 30 } },
        audio: false,
      })
      const track = display.getVideoTracks()[0]
      if (!track) return
      localStream.current?.addTrack(track)
      setLocalVideoStream(new MediaStream([track]))
      await Promise.all([...videoSenders.current.values()].map(sender => sender.replaceTrack(track)))
      setVideoEnabled(true)
      setScreenSharing(true)
      realtimeChannel.current?.track({ userId: profile.userId, username: profile.username, displayName: myDisplayName, videoEnabled: true })
      track.onended = () => {
        localStream.current?.removeTrack(track)
        void Promise.all([...videoSenders.current.values()].map(sender => sender.replaceTrack(null).catch(() => {})))
        setLocalVideoStream(null)
        setVideoEnabled(false)
        setScreenSharing(false)
        realtimeChannel.current?.track({ userId: profile.userId, username: profile.username, displayName: myDisplayName, videoEnabled: false })
      }
    } catch (error) {
      setScreenSharing(false)
      setCamError(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Screen share cancelled'
        : 'Screen could not be shared')
    }
  }

  const hasAnyVideo = videoEnabled || remoteVideoStreams.size > 0

  // ── Mic error screen ──
  if (micError) {
    const hostBlocksMicrophone = microphoneBlockedByHost()
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm">
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl w-full max-w-sm p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ backgroundColor: 'var(--color-accent)' + '1a' }}>
              <MicOffIcon />
            </div>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-fg)' }}>Choose a microphone</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-fg-muted)' }}>{micError}</p>
            </div>
          </div>
          {!hostBlocksMicrophone && <label className="mb-4 block">
            <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)]">Input device</span>
            <select value={pendingMicId} onChange={event => setPendingMicId(event.target.value)} className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2.5 text-sm text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]">
              <option value="">System default microphone</option>
              {audioInputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
            </select>
          </label>}
          <div className="flex gap-2">
            <button
              onClick={() => {
                if (hostBlocksMicrophone) window.open(window.location.href, '_blank', 'noopener,noreferrer')
                else applyMicrophone()
              }}
              className="flex-1 text-white text-sm font-medium py-2.5 rounded-xl"
              style={{ backgroundColor: 'var(--color-accent)' }}
            >
              {hostBlocksMicrophone ? 'Open standalone preview' : 'Try microphone'}
            </button>
            <button onClick={onLeave} className="flex-1 border text-sm py-2.5 rounded-xl" style={{ borderColor: 'var(--color-border)', color: 'var(--color-fg-muted)' }}>
              Leave
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <section
      className="mx-3 mt-3 border border-[var(--color-border)] rounded-xl bg-[var(--color-surface)] flex-shrink-0 overflow-hidden shadow-lg sm:mx-5 sm:mt-4"
      aria-label={`Voice channel ${channelName} in ${serverName}`}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-[var(--color-border)]">
        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${connecting ? 'bg-[var(--color-fg-muted)]' : 'bg-green-500'}`} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-[var(--color-fg)]">
            {connecting ? 'Connecting…' : `Voice Connected · ${channelName}`}
          </p>
          <p className="truncate text-[10px] text-[var(--color-fg-muted)]">{serverName}</p>
        </div>
        <div className="flex items-center gap-1">
          {camError && <span className="text-[10px] text-red-400 mr-1">{camError}</span>}
          <button onClick={() => { setPendingMicId(selectedMicId); setMicPickerOpen(open => !open) }} title="Switch microphone"
            className={`p-1.5 rounded transition-colors ${micPickerOpen ? 'text-[var(--color-fg)] bg-[var(--color-surface-3)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'}`}>
            <AudioInputIcon />
          </button>
          <button onClick={toggleScreenShare} title={screenSharing ? 'Stop sharing screen' : 'Share screen'}
            className={`p-1.5 rounded transition-colors ${screenSharing ? 'text-green-400 bg-green-400/10' : 'hover:text-[var(--color-fg)]'}`}
            style={{ color: screenSharing ? undefined : 'var(--color-fg-muted)' }}>
            <ScreenShareIcon />
          </button>
          <button onClick={toggleCamera} title={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
            className={`p-1.5 rounded transition-colors ${videoEnabled ? 'text-green-400 bg-green-400/10' : 'hover:text-[var(--color-fg)]'}`}
            style={{ color: videoEnabled ? undefined : 'var(--color-fg-muted)' }}>
            {videoEnabled ? <VideoOnIcon /> : <VideoOffIcon />}
          </button>
          <button onClick={toggleMute} title={muted ? 'Unmute' : 'Mute'}
            className="p-1.5 rounded transition-colors"
            style={{ color: muted ? 'var(--color-accent)' : 'var(--color-fg-muted)', backgroundColor: muted ? 'color-mix(in srgb, var(--color-accent) 10%, transparent)' : undefined }}>
            {muted ? <MicOffIcon /> : <MicIcon />}
          </button>
          <button onClick={onLeave} title="Leave voice" className="p-1.5 rounded transition-colors hover:text-red-400" style={{ color: 'var(--color-fg-muted)' }}>
            <PhoneOffIcon />
          </button>
        </div>
      </div>
      {micPickerOpen && (
        <div className="flex flex-col gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[var(--color-fg-muted)]">Microphone input</span>
            <select value={pendingMicId} onChange={event => setPendingMicId(event.target.value)} className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-fg)] outline-none focus:border-[var(--color-accent)]">
              <option value="">System default microphone</option>
              {audioInputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button onClick={() => setMicPickerOpen(false)} className="rounded-lg px-3 py-2 text-xs text-[var(--color-fg-muted)]">Cancel</button>
            <button onClick={applyMicrophone} className="rounded-lg bg-[var(--color-accent)] px-3 py-2 text-xs font-semibold text-white">Switch mic</button>
          </div>
        </div>
      )}

      {/* Video grid */}
      {hasAnyVideo && (
        <div className="p-3 grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
          {videoEnabled && (
            <div className="relative rounded-lg overflow-hidden bg-black aspect-video">
              <LocalVideo stream={localVideoStream} />
              <div className="absolute bottom-1 left-2 text-[10px] text-white/80 font-medium drop-shadow">{myDisplayName} ({screenSharing ? 'your screen' : 'you'})</div>
            </div>
          )}
          {participants
            .filter(p => p.userId !== profile.userId && remoteVideoStreams.has(p.userId))
            .map(p => (
              <RemoteVideo
                key={p.userId}
                stream={remoteVideoStreams.get(p.userId)!}
                label={p.displayName || p.username}
                speaking={isSpeaking(p.userId)}
              />
            ))
          }
          {/* Participants without camera (in video mode) */}
          {participants
            .filter(p => p.userId !== profile.userId && !remoteVideoStreams.has(p.userId))
            .map(p => (
              <div key={p.userId} className="relative rounded-lg aspect-video flex items-center justify-center" style={{ backgroundColor: `hsl(${avatarHue(p.username)}, 35%, 10%)` }}>
                <VCAvatar userId={p.userId} username={p.username} av={getAv(p)} size={48} ring={isSpeaking(p.userId)} />
                <div className="absolute bottom-1 left-2 text-[10px] text-white/60 font-medium">{p.displayName || p.username}</div>
              </div>
            ))
          }
        </div>
      )}

      {/* Audio-only participant row */}
      {!hasAnyVideo && (
        <div className="flex flex-wrap gap-2 px-4 py-3">
          {participants.map(p => (
            <div key={p.userId} className="flex items-center gap-1.5">
              <VCAvatar userId={p.userId} username={p.username} av={getAv(p)} size={24} ring={isSpeaking(p.userId)} />
              <span className={`text-xs transition-colors ${isSpeaking(p.userId) ? 'text-[var(--color-fg)]' : ''}`} style={{ color: isSpeaking(p.userId) ? undefined : 'var(--color-fg-muted)' }}>
                {p.displayName || p.username}
                {p.userId === profile.userId && !muted && speaking && ' 🎤'}
                {p.userId === profile.userId && muted && ' 🔇'}
              </span>
            </div>
          ))}
          {participants.length === 0 && !connecting && (
            <span className="text-xs" style={{ color: 'var(--color-fg-muted)' }}>No one else is here yet</span>
          )}
        </div>
      )}
    </section>
  )
}

function MicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
      <line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>
    </svg>
  )
}
function MicOffIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="1" y1="1" x2="23" y2="23"/>
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/>
      <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/>
      <line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>
    </svg>
  )
}
function VideoOnIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>
    </svg>
  )
}
function ScreenShareIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4M8 11l4-4 4 4M12 7v7" />
    </svg>
  )
}
function AudioInputIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4M8 22h8" />
      <path d="m18 3 3 3-3 3" />
    </svg>
  )
}
function VideoOffIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="1" y1="1" x2="23" y2="23"/>
      <path d="M7 7H4a2 2 0 0 0-2 2v9.5"/><path d="M9.5 4H16a2 2 0 0 1 2 2v7.5"/>
      <path d="M16 11.37V17"/><path d="M23 7l-7 5 7 5V7z"/>
    </svg>
  )
}
function PhoneOffIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07"/>
      <path d="M14.5 2.5a10 10 0 0 0-10 10"/>
      <line x1="23" y1="1" x2="1" y2="23"/>
    </svg>
  )
}
