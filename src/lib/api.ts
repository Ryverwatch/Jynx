import { supabase, supabaseUrl } from './supabase'
import { IMMUTABLE_CACHE_SECONDS, optimizeImageFile } from './mediaOptimization'

export interface Report {
  id: string
  reporter_id: string | null
  target_id: string | null
  reporter_username: string
  target_username: string
  category: string
  reason: string
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
  reviewed_at: string | null
}

export interface Ban {
  user_id: string
  reason: string
  created_at: string
}

export interface UserTimeout {
  user_id: string
  expires_at: string
  created_at: string
}

export interface MessageReaction {
  message_id: string
  user_id: string
  emoji: string
  created_at: string
}

export interface ServerRole {
  id: string
  name: string
  color: string
  position: number
  is_default: boolean
  manage_channels: boolean
  manage_messages: boolean
  create_invites: boolean
  manage_roles: boolean
  manage_server: boolean
  administrator: boolean
}

export interface ChannelPermissionOverride {
  channel_id: string
  role_id: string
  can_view: boolean | null
  can_send: boolean | null
}

export interface ChatServer {
  id: string
  name: string
  owner_id: string | null
  icon_color: string
  icon_url: string | null
  is_system: boolean
  description: string
  discoverable: boolean
  discovery_tags: string[]
  server_tag: string | null
  banner_color: string
  traits: string[]
  games: string[]
  welcome_message: string
  verification_level: 'none' | 'low' | 'medium' | 'high'
  default_notifications: 'all' | 'mentions'
  created_at: string
}

export interface ServerAsset {
  id: string
  server_id: string
  kind: 'emoji' | 'sticker' | 'sound'
  name: string
  url: string
  storage_path: string
  created_at: string
}

export interface ServerMemberDirectoryEntry {
  user_id: string
  username: string
  display_name: string
  joined_at: string
  role_ids: string[]
}

export interface ServerInvite {
  code: string
  created_by: string
  uses: number
  max_uses: number | null
  expires_at: string | null
  revoked: boolean
  created_at: string
}

export interface ServerBan {
  user_id: string
  username: string
  reason: string
  created_at: string
}

export interface DirectMessage {
  id: string
  conversation_id: string
  sender_id: string
  content: string | null
  media_url: string | null
  media_type: 'image' | null
  delivered_at: string
  read_at: string | null
  created_at: string
}

export interface DirectConversationPreference {
  themeMode: 'default' | 'dynamic' | 'wallpaper'
  accentColor: string
  wallpaperId: string | null
}

export interface DirectConversationSummary {
  conversationId: string
  otherUserId: string
  username: string
  displayName: string
  avatarUrl?: string
  avatarColor?: string
  avatarEmoji?: string
  lastMessage: string
  lastMessageAt: string
  unreadCount: number
}

export interface Friendship {
  requesterId: string
  addresseeId: string
  status: 'pending' | 'accepted'
  createdAt: string
}

export interface GroupConversationSummary {
  id: string
  name: string
  ownerId: string
  memberIds: string[]
  lastMessage: string
  lastMessageAt: string
}

export interface GroupDirectMessage {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  created_at: string
}

export interface AppNotification {
  id: string
  recipient_id: string
  actor_id: string
  actor_username: string
  actor_display_name: string
  kind: 'mention' | 'direct_message'
  channel_id: string | null
  message_id: string | null
  conversation_id: string | null
  direct_message_id: string | null
  read_at: string | null
  created_at: string
}

export interface ProfileLabelContext {
  outgoingLabel: string | null
  incomingLabel: string | null
  publicPartners: { userId: string; username: string }[]
}

export interface AccountServerTag {
  server_id: string
  server_name: string
  tag: string
  icon_color: string
  active: boolean
}

export interface VisibleServerTag {
  user_id: string
  server_id: string
  server_name: string
  tag: string
  icon_color: string
}

export interface DiscoverableServer {
  id: string
  name: string
  description: string
  icon_color: string
  discovery_tags: string[]
  member_count: number
  joined: boolean
}

export interface InvitePreview {
  code: string
  server_id: string
  server_name: string
  icon_color: string
  member_count: number
  expires_at: string | null
}

export interface AIRoom {
  id: string
  name: string
  created_by: string
  created_at: string
  last_activity_at: string
}

export interface AIRoomMessage {
  id: string
  room_id: string
  user_id: string
  username: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export interface Suggestion {
  id: string
  submitter_username: string
  content: string
  status: 'pending' | 'approved' | 'declined'
  created_at: string
  reviewed_at: string | null
  added_at: string | null
}

export interface SkoolRealComment {
  id: string
  user_id: string
  username: string
  content: string
  created_at: string
  parent_comment_id: string | null
  likes: string[]
}

export interface SkoolReal {
  id: string
  user_id: string
  username: string
  video_url: string
  video_source: 'supabase' | 'youtube'
  youtube_video_id: string | null
  processing_status: 'processing' | 'ready' | 'failed'
  caption: string
  created_at: string
  likes: string[]
  comments: SkoolRealComment[]
  views: number
  author: {
    displayName?: string
    avatarColor?: string
    avatarEmoji?: string
    avatarUrl?: string
    bio?: string
    bannerColor?: string
    bannerUrl?: string
    createdAt?: string
    isAdmin: boolean
    isOwner: boolean
    isVerified: boolean
  }
}

export interface SkoolRealPreview {
  id: string
  user_id: string
  video_url: string
  youtube_video_id: string | null
  caption: string
  created_at: string
  views: number
}

const youtubeServerUrl = `${supabaseUrl}/functions/v1/server/make-server-b603fe12/youtube`
const serverHealthUrl = `${supabaseUrl}/functions/v1/server/make-server-b603fe12/health`
const uploadServiceMissingMessage = 'SKOOLreals upload service is not deployed yet. Deploy the Supabase “server” Edge Function, then try again.'

async function callYouTubeServer<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Not authenticated')
  let response: Response
  try {
    response = await fetch(`${youtubeServerUrl}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    })
  } catch {
    // A missing Edge Function fails CORS preflight, which browsers otherwise expose
    // only as the unhelpful "Failed to fetch" network error.
    try {
      const health = await fetch(serverHealthUrl)
      const healthResult = await health.json().catch(() => ({}))
      if (health.status === 404 && healthResult?.code === 'NOT_FOUND') {
        throw new Error(uploadServiceMissingMessage)
      }
    } catch (healthError) {
      if (healthError instanceof Error && healthError.message === uploadServiceMissingMessage) throw healthError
    }
    throw new Error('Could not reach the SKOOLreals upload service. Check your connection and try again.')
  }
  const result = response.status === 204 ? null : await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 404 && result?.code === 'NOT_FOUND') {
      throw new Error(uploadServiceMissingMessage)
    }
    const message = result && typeof result.error === 'string' ? result.error : 'The YouTube request failed.'
    throw new Error(message)
  }
  return result as T
}

export const api = {
  getFriendships: async (): Promise<Friendship[]> => {
    const { data, error } = await supabase
      .from('friendships')
      .select('requester_id, addressee_id, status, created_at')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return (data || []).map(row => ({
      requesterId: row.requester_id,
      addresseeId: row.addressee_id,
      status: row.status,
      createdAt: row.created_at,
    }))
  },

  sendFriendRequest: async (targetUserId: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    const { error } = await supabase.from('friendships').insert({
      requester_id: user.id,
      addressee_id: targetUserId,
    })
    if (error) throw new Error(error.code === '23505' ? 'A friend request already exists.' : error.message)
  },

  acceptFriendRequest: async (requesterId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_accept_friend_request', { p_requester_id: requesterId })
    if (error) throw new Error(error.message)
  },

  removeFriendship: async (requesterId: string, addresseeId: string): Promise<void> => {
    const { error } = await supabase
      .from('friendships')
      .delete()
      .eq('requester_id', requesterId)
      .eq('addressee_id', addresseeId)
    if (error) throw new Error(error.message)
  },

  createGroupConversation: async (name: string, memberIds: string[]): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_create_group_dm', {
      p_name: name,
      p_member_ids: memberIds,
    })
    if (error) throw new Error(error.message)
    return data as string
  },

  getGroupConversations: async (): Promise<GroupConversationSummary[]> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []
    const { data: memberships, error } = await supabase
      .from('group_conversation_members')
      .select('conversation_id')
      .eq('user_id', user.id)
    if (error) throw new Error(error.message)
    const ids = (memberships || []).map(row => row.conversation_id)
    if (!ids.length) return []
    const [{ data: groups }, { data: members }, { data: messages }] = await Promise.all([
      supabase.from('group_conversations').select('id, name, owner_id, created_at').in('id', ids),
      supabase.from('group_conversation_members').select('conversation_id, user_id').in('conversation_id', ids),
      supabase.from('group_direct_messages').select('conversation_id, content, created_at').in('conversation_id', ids).order('created_at', { ascending: false }).limit(1000),
    ])
    return (groups || []).map(group => {
      const latest = (messages || []).find(message => message.conversation_id === group.id)
      return {
        id: group.id,
        name: group.name,
        ownerId: group.owner_id,
        memberIds: (members || []).filter(member => member.conversation_id === group.id).map(member => member.user_id),
        lastMessage: latest?.content || 'No messages yet',
        lastMessageAt: latest?.created_at || group.created_at,
      }
    }).sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt))
  },

  getGroupDirectMessages: async (conversationId: string): Promise<GroupDirectMessage[]> => {
    const { data, error } = await supabase
      .from('group_direct_messages')
      .select('id, conversation_id, sender_id, content, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(300)
    if (error) throw new Error(error.message)
    return (data || []).reverse()
  },

  sendGroupDirectMessage: async (conversationId: string, content: string): Promise<GroupDirectMessage> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    const { data, error } = await supabase
      .from('group_direct_messages')
      .insert({ conversation_id: conversationId, sender_id: user.id, content: content.trim() })
      .select('id, conversation_id, sender_id, content, created_at')
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  getOrCreateDirectConversation: async (targetUserId: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_get_or_create_dm', { p_target_id: targetUserId })
    if (error) throw new Error(error.message)
    return data as string
  },

  getDirectConversations: async (): Promise<DirectConversationSummary[]> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []
    const { data: conversations, error } = await supabase
      .from('direct_conversations')
      .select('id, user_one, user_two, created_at')
      .or(`user_one.eq.${user.id},user_two.eq.${user.id}`)
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    if (!conversations?.length) return []

    const otherIds = conversations.map(conversation =>
      conversation.user_one === user.id ? conversation.user_two : conversation.user_one
    )
    const [{ data: profiles }, { data: messages }] = await Promise.all([
      supabase.from('profiles').select('id, username, display_name, avatar_url, avatar_color, avatar_emoji').in('id', otherIds),
      supabase
        .from('direct_messages')
        .select('conversation_id, sender_id, content, media_type, read_at, created_at')
        .in('conversation_id', conversations.map(conversation => conversation.id))
        .order('created_at', { ascending: false })
        .limit(1000),
    ])
    const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]))
    return conversations.map(conversation => {
      const otherUserId = conversation.user_one === user.id ? conversation.user_two : conversation.user_one
      const profile = profileMap.get(otherUserId)
      const conversationMessages = (messages || []).filter(message => message.conversation_id === conversation.id)
      const latest = conversationMessages[0]
      return {
        conversationId: conversation.id,
        otherUserId,
        username: profile?.username || 'unknown',
        displayName: profile?.display_name || profile?.username || 'Unknown user',
        avatarUrl: profile?.avatar_url || undefined,
        avatarColor: profile?.avatar_color || undefined,
        avatarEmoji: profile?.avatar_emoji || undefined,
        lastMessage: latest?.content || (latest?.media_type === 'image' ? 'Photo' : 'No messages yet'),
        lastMessageAt: latest?.created_at || conversation.created_at,
        unreadCount: conversationMessages.filter(message => message.sender_id !== user.id && !message.read_at).length,
      }
    }).sort((first, second) => Date.parse(second.lastMessageAt) - Date.parse(first.lastMessageAt))
  },

  getDirectMessages: async (conversationId: string): Promise<DirectMessage[]> => {
    const { data, error } = await supabase
      .from('direct_messages')
      .select('id, conversation_id, sender_id, content, media_url, media_type, delivered_at, read_at, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(300)
    if (error) throw new Error(error.message)
    return (data || []).reverse()
  },

  sendDirectMessage: async (
    conversationId: string,
    content: string,
    media?: { url: string; type: 'image' },
  ): Promise<DirectMessage> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    const { data, error } = await supabase
      .from('direct_messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        content: content.trim() || null,
        media_url: media?.url || null,
        media_type: media?.type || null,
      })
      .select('id, conversation_id, sender_id, content, media_url, media_type, delivered_at, read_at, created_at')
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  uploadDirectMessageImage: async (file: File): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      throw new Error('Choose an image under 10 MB.')
    }
    const uploadFile = await optimizeImageFile(file, { maxWidth: 1600, maxHeight: 1600, quality: 0.78 })
    if (uploadFile.size > 2 * 1024 * 1024) throw new Error('This image is still too large after optimization.')
    const ext = uploadFile.name.split('.').pop()?.toLowerCase() || 'webp'
    const path = `chat/${user.id}/dm-${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from('avatars').upload(path, uploadFile, {
      upsert: false,
      contentType: uploadFile.type,
      cacheControl: IMMUTABLE_CACHE_SECONDS,
    })
    if (error) throw new Error(error.message)
    return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
  },

  getDirectConversationPreference: async (conversationId: string): Promise<DirectConversationPreference> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { themeMode: 'default', accentColor: '#B3241F', wallpaperId: null }
    const { data, error } = await supabase
      .from('direct_conversation_preferences')
      .select('theme_mode, accent_color, wallpaper_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return {
      themeMode: data?.theme_mode || 'default',
      accentColor: data?.accent_color || '#B3241F',
      wallpaperId: data?.wallpaper_id || null,
    }
  },

  saveDirectConversationPreference: async (
    conversationId: string,
    preference: DirectConversationPreference,
  ): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    const { error } = await supabase.from('direct_conversation_preferences').upsert({
      conversation_id: conversationId,
      user_id: user.id,
      theme_mode: preference.themeMode,
      accent_color: preference.accentColor,
      wallpaper_id: preference.wallpaperId,
      updated_at: new Date().toISOString(),
    })
    if (error) throw new Error(error.message)
  },

  markDirectConversationRead: async (conversationId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_mark_dm_read', { p_conversation_id: conversationId })
    if (error) throw new Error(error.message)
  },

  getNotifications: async (): Promise<AppNotification[]> => {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, recipient_id, actor_id, kind, channel_id, message_id, conversation_id, direct_message_id, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) throw new Error(error.message)
    const actorIds = [...new Set((data || []).map(item => item.actor_id))]
    const { data: profiles } = actorIds.length
      ? await supabase.from('profiles').select('id, username, display_name').in('id', actorIds)
      : { data: [] }
    const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]))
    return (data || []).map(item => {
      const actor = profileMap.get(item.actor_id)
      return {
        ...item,
        actor_username: actor?.username || 'unknown',
        actor_display_name: actor?.display_name || actor?.username || 'Unknown user',
      } as AppNotification
    })
  },

  markNotificationRead: async (notificationId: string): Promise<void> => {
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', notificationId)
    if (error) throw new Error(error.message)
  },

  markAllNotificationsRead: async (): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('recipient_id', user.id)
      .is('read_at', null)
    if (error) throw new Error(error.message)
  },

  markDirectNotificationsRead: async (conversationId: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('recipient_id', user.id)
      .eq('conversation_id', conversationId)
      .is('read_at', null)
    if (error) throw new Error(error.message)
  },

  getChannelServerId: async (channelId: string): Promise<string | null> => {
    const { data, error } = await supabase.from('channels').select('server_id').eq('id', channelId).maybeSingle()
    if (error) return null
    return data?.server_id || null
  },

  getProfileLabelContext: async (targetUserId: string): Promise<ProfileLabelContext> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { outgoingLabel: null, incomingLabel: null, publicPartners: [] }
    const [{ data: labels, error }, { data: relationships }] = await Promise.all([
      supabase
        .from('user_labels')
        .select('labeler_id, target_id, label')
        .or(`and(labeler_id.eq.${user.id},target_id.eq.${targetUserId}),and(labeler_id.eq.${targetUserId},target_id.eq.${user.id})`),
      supabase.rpc('skool_public_relationships', { p_user_id: targetUserId }),
    ])
    if (error) throw new Error(error.message)
    return {
      outgoingLabel: labels?.find(label => label.labeler_id === user.id && label.target_id === targetUserId)?.label || null,
      incomingLabel: labels?.find(label => label.labeler_id === targetUserId && label.target_id === user.id)?.label || null,
      publicPartners: (relationships || []).map((relationship: any) => ({
        userId: relationship.partner_id,
        username: relationship.partner_username,
      })),
    }
  },

  setUserLabel: async (targetUserId: string, label: string | null): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated.')
    if (!label) {
      const { error } = await supabase.from('user_labels').delete().eq('labeler_id', user.id).eq('target_id', targetUserId)
      if (error) throw new Error(error.message)
      return
    }
    const { error } = await supabase.from('user_labels').upsert({
      labeler_id: user.id,
      target_id: targetUserId,
      label,
      updated_at: new Date().toISOString(),
    })
    if (error) throw new Error(error.message)
  },

  getMyTimeout: async (): Promise<UserTimeout | null> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const { data, error } = await supabase
      .from('timeouts')
      .select('user_id, expires_at, created_at')
      .eq('user_id', user.id)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()
    if (error && (error.code === '42P01' || error.code === 'PGRST205')) return null
    if (error) throw new Error(error.message)
    return data
  },

  timeoutUser: async (username: string, durationSeconds: number): Promise<void> => {
    const { error } = await supabase.rpc('skool_timeout_user', {
      p_username: username,
      p_duration_seconds: durationSeconds,
    })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Timeouts are not set up yet. Run the timeout SQL in Supabase.')
      }
      throw new Error(error.message)
    }
  },

  clearTimeout: async (username: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_clear_timeout', { p_username: username })
    if (error) throw new Error(error.message)
  },

  deleteOwnAccount: async (): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')

    const bucket = supabase.storage.from('avatars')
    const realsBucket = supabase.storage.from('skoolreals')
    const paths: string[] = []
    const [{ data: avatarFiles }, { data: chatFiles }, { data: realFiles }] = await Promise.all([
      bucket.list(user.id),
      bucket.list(`chat/${user.id}`),
      realsBucket.list(user.id),
    ])
    avatarFiles?.forEach(file => paths.push(`${user.id}/${file.name}`))
    chatFiles?.forEach(file => paths.push(`chat/${user.id}/${file.name}`))
    if (paths.length) await bucket.remove(paths)
    if (realFiles?.length) await realsBucket.remove(realFiles.map(file => `${user.id}/${file.name}`))

    const { error } = await supabase.rpc('skool_delete_own_account')
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Account deletion is not set up yet. Run the account deletion SQL in Supabase.')
      }
      throw new Error(error.message)
    }

    await supabase.auth.signOut({ scope: 'local' })
  },

  getBannedUserIds: async (): Promise<string[]> => {
    const { data, error } = await supabase.rpc('skool_get_banned_user_ids')
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) return []
      throw new Error(error.message)
    }
    return (data || []).map((row: { user_id: string }) => row.user_id)
  },

  getBan: async (userId: string): Promise<Ban | null> => {
    const { data, error } = await supabase.from('bans').select('user_id, reason, created_at').eq('user_id', userId).maybeSingle()
    // Older installations still work until the reporting migration is applied.
    if (error && (error.code === '42P01' || error.code === 'PGRST205')) return null
    if (error) throw new Error(error.message)
    return data
  },

  banUser: async (username: string, reason: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_ban_user', {
      p_username: username,
      p_reason: reason,
    })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Direct bans are not set up yet. Run the owner ban commands SQL in Supabase.')
      }
      throw new Error(error.message)
    }
    return data as string
  },

  unbanUser: async (username: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_unban_user', {
      p_username: username,
    })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Direct bans are not set up yet. Run the owner ban commands SQL in Supabase.')
      }
      throw new Error(error.message)
    }
    return data as string
  },

  findReportTarget: async (username: string) => {
    const { data, error } = await supabase.from('profiles').select('id, username, is_owner').eq('username', username.toLowerCase()).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('Username not found. Use /report username with their unique username, not their display name.')
    if (data.is_owner) throw new Error('Owners cannot be reported, even by other owners.')
    return data
  },

  submitReport: async (username: string, category: string, reason: string) => {
    const { error } = await supabase.rpc('skool_submit_report', { p_username: username, p_category: category, p_reason: reason })
    if (error) throw new Error(error.message.includes('schema cache') ? 'Reporting is not set up yet. Ask an owner to run the reporting SQL migration.' : error.message)
  },

  getReports: async (): Promise<Report[]> => {
    const { data, error } = await supabase.from('reports').select('*').order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return data || []
  },

  reviewReport: async (reportId: string, accept: boolean) => {
    const { error } = await supabase.rpc('skool_review_report', { p_report_id: reportId, p_accept: accept })
    if (error) throw new Error(error.message)
  },

  submitSuggestion: async (content: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_submit_suggestion', { p_content: content })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Suggestions are not set up yet. Run the suggestion SQL in Supabase.')
      }
      throw new Error(error.message)
    }
  },

  getSuggestions: async (): Promise<Suggestion[]> => {
    const { data, error } = await supabase
      .from('suggestions')
      .select('id, submitter_username, content, status, created_at, reviewed_at, added_at')
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return data || []
  },

  reviewSuggestion: async (suggestionId: string, approve: boolean): Promise<void> => {
    const { error } = await supabase.rpc('skool_review_suggestion', {
      p_suggestion_id: suggestionId,
      p_approve: approve,
    })
    if (error) throw new Error(error.message)
  },

  markSuggestionAdded: async (suggestionId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_mark_suggestion_added', {
      p_suggestion_id: suggestionId,
    })
    if (error) throw new Error(error.message)
  },

  checkSetup: async (): Promise<boolean> => {
    const { error } = await supabase.from('profiles').select('id').limit(1)
    return !error
  },

  checkUsername: async (username: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    const query = supabase
      .from('profiles')
      .select('id')
      .eq('username', username.toLowerCase())
    // Exclude the current user's own profile so they can reclaim their username
    if (user) query.neq('id', user.id)
    const { data } = await query.maybeSingle()
    return { available: !data }
  },

  claimUsername: async (username: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const clean = username.toLowerCase().trim()

    // Try insert first
    const { error: insertError } = await supabase
      .from('profiles')
      .insert({ id: user.id, username: clean })

    if (insertError) {
      // PK conflict = user already has a profile, update their username instead
      if (insertError.message.includes('profiles_pkey') || insertError.message.includes('primary key')) {
        const { error: updateError } = await supabase
          .from('profiles')
          .update({ username: clean })
          .eq('id', user.id)
        if (updateError) {
          if (updateError.code === '23505') throw new Error('Username already taken')
          throw new Error(updateError.message)
        }
      } else if (insertError.code === '23505') {
        throw new Error('Username already taken')
      } else {
        throw new Error(insertError.message)
      }
    }

    return { username: clean, userId: user.id, isAdmin: false, isOwner: false, isVerified: false }
  },

  getMe: async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { profile: null }
    let { data, error } = await supabase
      .from('profiles')
      .select('username, is_admin, is_owner, is_verified, avatar_color, avatar_emoji, avatar_url, display_name, bio, banner_color, banner_url, created_at, can_be_pinged')
      .eq('id', user.id)
      .maybeSingle()
    if (error) {
      const fallback = await supabase
        .from('profiles')
        .select('username, is_admin, is_owner, is_verified, avatar_color, avatar_emoji, avatar_url, display_name, bio, banner_color, created_at, can_be_pinged')
        .eq('id', user.id)
        .maybeSingle()
      data = fallback.data ? { ...fallback.data, banner_url: null } as typeof data : null
    }
    return {
      profile: data
        ? { username: data.username, userId: user.id, isAdmin: data.is_admin ?? false, isOwner: data.is_owner ?? false, isVerified: data.is_verified ?? false, avatarColor: data.avatar_color, avatarEmoji: data.avatar_emoji, avatarUrl: data.avatar_url, displayName: data.display_name ?? '', bio: data.bio ?? '', bannerColor: data.banner_color ?? '#B3241F', bannerUrl: data.banner_url ?? undefined, createdAt: data.created_at, canBePinged: data.can_be_pinged ?? true }
        : null,
    }
  },

  updateDisplayName: async (displayName: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName.trim() || null })
      .eq('id', user.id)
    if (error) throw new Error(error.message)
  },

  updateUsername: async (username: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_update_username', {
      p_username: username,
    })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Username changes are not set up yet. Run the username SQL in Supabase.')
      }
      throw new Error(error.message)
    }
    return data as string
  },

  updateProfileDetails: async (bio: string, bannerColor: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('profiles')
      .update({ bio: bio.trim() || null, banner_color: bannerColor })
      .eq('id', user.id)
    if (error) {
      if (error.message.includes('bio') || error.message.includes('banner_color') || error.message.includes('schema cache')) {
        throw new Error('Profile customization is not set up yet. Run the profile system SQL migration in Supabase.')
      }
      throw new Error(error.message)
    }
  },

  setAdmin: async (userId: string, isAdmin: boolean) => {
    const { error } = await supabase.rpc('skool_set_admin', { p_user_id: userId, p_is_admin: isAdmin })
    if (error) throw new Error(error.message)
  },

  setAdminByUsername: async (username: string, isAdmin: boolean): Promise<{ id: string; username: string }> => {
    const clean = username.trim().replace(/^@/, '').toLowerCase()
    const { data: target, error: targetError } = await supabase
      .from('profiles')
      .select('id, username, is_owner')
      .eq('username', clean)
      .maybeSingle()
    if (targetError) throw new Error(targetError.message)
    if (!target) throw new Error('User not found.')
    if (target.is_owner) throw new Error('Owner powers cannot be changed with this command.')

    const { error } = await supabase.rpc('skool_set_admin', {
      p_user_id: target.id,
      p_is_admin: isAdmin,
    })
    if (error) throw new Error(error.message)
    return { id: target.id, username: target.username }
  },

  setVerifiedByUsername: async (username: string, isVerified: boolean): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_set_verified', {
      p_username: username,
      p_is_verified: isVerified,
    })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) {
        throw new Error('Verification commands are not set up yet. Run the verification commands SQL in Supabase.')
      }
      throw new Error(error.message)
    }
    return data as string
  },

  updateAvatar: async (avatarColor: string, avatarEmoji: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('profiles')
      .update({ avatar_color: avatarColor, avatar_emoji: avatarEmoji, avatar_url: null })
      .eq('id', user.id)
    if (error) throw new Error(error.message)
    const bucket = supabase.storage.from('avatars')
    const { data: existing } = await bucket.list(user.id)
    const avatars = (existing || [])
      .filter(entry => entry.name.startsWith('avatar'))
      .map(entry => `${user.id}/${entry.name}`)
    if (avatars.length) await bucket.remove(avatars)
  },

  uploadAvatar: async (file: File): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    if (!file.type.startsWith('image/') || file.size > 8 * 1024 * 1024) throw new Error('Choose an image under 8 MB.')
    const uploadFile = await optimizeImageFile(file, { maxWidth: 512, maxHeight: 512, quality: 0.8 })
    if (uploadFile.size > 2 * 1024 * 1024) throw new Error('This image is still too large after optimization. Choose a smaller image.')
    const ext = uploadFile.name.split('.').pop() || 'webp'
    const path = `${user.id}/avatar-${Date.now()}.${ext}`
    const bucket = supabase.storage.from('avatars')
    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, uploadFile, { upsert: false, contentType: uploadFile.type, cacheControl: IMMUTABLE_CACHE_SECONDS })
    if (uploadError) throw new Error(uploadError.message)
    const { data } = bucket.getPublicUrl(path)
    const url = data.publicUrl
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ avatar_url: url, avatar_color: null, avatar_emoji: null })
      .eq('id', user.id)
    if (updateError) {
      await bucket.remove([path])
      throw new Error(updateError.message)
    }
    const { data: existing } = await bucket.list(user.id)
    const oldAvatars = (existing || [])
      .filter(entry => entry.name.startsWith('avatar') && entry.name !== path.split('/').pop())
      .map(entry => `${user.id}/${entry.name}`)
    if (oldAvatars.length) await bucket.remove(oldAvatars)
    return url
  },

  uploadBanner: async (file: File): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    if (!file.type.startsWith('image/')) throw new Error('Choose an image file')
    if (file.size > 8 * 1024 * 1024) throw new Error('Banner images must be smaller than 8 MB')

    const uploadFile = await optimizeImageFile(file, { maxWidth: 1600, maxHeight: 900, quality: 0.78 })
    if (uploadFile.size > 2 * 1024 * 1024) throw new Error('This banner is still too large after optimization. Choose a smaller image.')
    const bucket = supabase.storage.from('avatars')
    const { data: existing } = await bucket.list(user.id)
    const oldBanners = (existing || [])
      .filter(entry => entry.name.startsWith('banner-') || entry.name.startsWith('banner.'))
      .map(entry => `${user.id}/${entry.name}`)

    const ext = uploadFile.name.split('.').pop()?.toLowerCase() || 'webp'
    const path = `${user.id}/banner-${Date.now()}.${ext}`
    const { error: uploadError } = await bucket.upload(path, uploadFile, {
      upsert: true,
      contentType: uploadFile.type,
      cacheControl: IMMUTABLE_CACHE_SECONDS,
    })
    if (uploadError) throw new Error(uploadError.message)

    const { data } = bucket.getPublicUrl(path)
    const url = data.publicUrl
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ banner_url: url })
      .eq('id', user.id)
    if (updateError) {
      await bucket.remove([path])
      if (updateError.message.includes('banner_url') || updateError.message.includes('schema cache')) {
        throw new Error('Custom banners are not set up yet. Run the profile banners SQL migration in Supabase.')
      }
      throw new Error(updateError.message)
    }
    if (oldBanners.length) await bucket.remove(oldBanners)
    return url
  },

  removeBanner: async (): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('profiles')
      .update({ banner_url: null })
      .eq('id', user.id)
    if (error) {
      if (error.message.includes('banner_url') || error.message.includes('schema cache')) {
        throw new Error('Custom banners are not set up yet. Run the profile banners SQL migration in Supabase.')
      }
      throw new Error(error.message)
    }

    const bucket = supabase.storage.from('avatars')
    const { data: existing } = await bucket.list(user.id)
    const banners = (existing || [])
      .filter(entry => entry.name.startsWith('banner-') || entry.name.startsWith('banner.'))
      .map(entry => `${user.id}/${entry.name}`)
    if (banners.length) await bucket.remove(banners)
  },

  getServers: async (): Promise<ChatServer[]> => {
    const { data, error } = await supabase
      .from('servers')
      .select('id, name, owner_id, icon_color, icon_url, is_system, description, discoverable, discovery_tags, server_tag, banner_color, traits, games, welcome_message, verification_level, default_notifications, created_at')
      .order('is_system', { ascending: false })
      .order('created_at', { ascending: true })
    if (error && (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('Could not find the table'))) {
      return [{
        id: 'legacy',
        name: 'SKOOLchat Community',
        owner_id: null,
        icon_color: '#B3241F',
        icon_url: null,
        is_system: true,
        description: 'The original SKOOLchat community.',
        discoverable: false,
        discovery_tags: [],
        server_tag: null,
        banner_color: '#B3241F',
        traits: [],
        games: [],
        welcome_message: '',
        verification_level: 'none',
        default_notifications: 'all',
        created_at: new Date(0).toISOString(),
      }]
    }
    if (error) {
      const fallback = await supabase
        .from('servers')
        .select('id, name, owner_id, icon_color, is_system, created_at')
        .order('is_system', { ascending: false })
        .order('created_at', { ascending: true })
      if (fallback.error) throw new Error(fallback.error.message)
      return (fallback.data || []).map(server => ({
        ...server,
        icon_url: null,
        description: '',
        discoverable: false,
        discovery_tags: [],
        server_tag: null,
        banner_color: '#B3241F',
        traits: [],
        games: [],
        welcome_message: '',
        verification_level: 'none',
        default_notifications: 'all',
      }))
    }
    return data || []
  },

  createServer: async (name: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_create_server', { p_name: name.trim() })
    if (error) throw new Error(error.message)
    return data as string
  },

  createServerInvite: async (
    serverId: string,
    expiresInHours: number | null = 168,
    customCode?: string,
  ): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_create_server_invite', {
      p_server_id: serverId,
      p_expires_in_hours: expiresInHours,
      p_max_uses: null,
      p_custom_code: customCode?.trim().toLowerCase() || null,
    })
    if (error) throw new Error(error.message)
    return data as string
  },

  previewServerInvite: async (code: string): Promise<InvitePreview | null> => {
    const { data, error } = await supabase.rpc('skool_preview_server_invite', { p_code: code.toLowerCase() })
    if (error) throw new Error(error.message)
    return (data?.[0] || null) as InvitePreview | null
  },

  joinServerInvite: async (code: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_join_server_invite', { p_code: code.toLowerCase() })
    if (error) throw new Error(error.message)
    return data as string
  },

  leaveServer: async (serverId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_leave_server', { p_server_id: serverId })
    if (error) throw new Error(error.message)
  },

  discoverServers: async (search = ''): Promise<DiscoverableServer[]> => {
    const { data, error } = await supabase.rpc('skool_discover_servers', { p_search: search.trim() })
    if (error) throw new Error(error.message)
    return (data || []).map((row: any) => ({ ...row, member_count: Number(row.member_count) }))
  },

  joinDiscoveredServer: async (serverId: string): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_join_discovered_server', { p_server_id: serverId })
    if (error) throw new Error(error.message)
    return data as string
  },

  updateServerSettings: async (
    serverId: string,
    settings: { name: string; description: string; discoverable: boolean; discoveryTags: string[] },
  ): Promise<void> => {
    const { error } = await supabase.rpc('skool_update_server_settings', {
      p_server_id: serverId,
      p_name: settings.name.trim(),
      p_description: settings.description.trim(),
      p_discoverable: settings.discoverable,
      p_discovery_tags: settings.discoveryTags,
    })
    if (error) throw new Error(error.message)
  },

  updateServerProfile: async (
    serverId: string,
    settings: {
      name: string
      description: string
      bannerColor: string
      traits: string[]
      games: string[]
      welcomeMessage: string
      verificationLevel: ChatServer['verification_level']
      defaultNotifications: ChatServer['default_notifications']
      discoverable: boolean
      discoveryTags: string[]
    },
  ): Promise<void> => {
    const { error } = await supabase.rpc('skool_update_server_profile', {
      p_server_id: serverId,
      p_name: settings.name,
      p_description: settings.description,
      p_banner_color: settings.bannerColor,
      p_traits: settings.traits,
      p_games: settings.games,
      p_welcome_message: settings.welcomeMessage,
      p_verification_level: settings.verificationLevel,
      p_default_notifications: settings.defaultNotifications,
      p_discoverable: settings.discoverable,
      p_discovery_tags: settings.discoveryTags,
    })
    if (error) throw new Error(error.message)
  },

  uploadServerIcon: async (serverId: string, file: File): Promise<string> => {
    if (!file.type.startsWith('image/') || file.size > 8 * 1024 * 1024) throw new Error('Server icons must be images under 8 MB.')
    const uploadFile = await optimizeImageFile(file, { maxWidth: 512, maxHeight: 512, quality: 0.8 })
    if (uploadFile.size > 2 * 1024 * 1024) throw new Error('This icon is still too large after optimization.')
    const ext = uploadFile.name.split('.').pop()?.toLowerCase() || 'webp'
    const storagePath = `${serverId}/icon/${Date.now()}.${ext}`
    const { data: previousServer } = await supabase
      .from('servers')
      .select('icon_storage_path')
      .eq('id', serverId)
      .maybeSingle()
    const { error: uploadError } = await supabase.storage.from('server-assets').upload(storagePath, uploadFile, {
      contentType: uploadFile.type,
      cacheControl: IMMUTABLE_CACHE_SECONDS,
    })
    if (uploadError) throw new Error(uploadError.message)
    const { data } = supabase.storage.from('server-assets').getPublicUrl(storagePath)
    const { error } = await supabase.rpc('skool_update_server_icon', { p_server_id: serverId, p_icon_url: data.publicUrl, p_storage_path: storagePath })
    if (error) {
      await supabase.storage.from('server-assets').remove([storagePath])
      throw new Error(error.message)
    }
    if (previousServer?.icon_storage_path && previousServer.icon_storage_path !== storagePath) {
      await supabase.storage.from('server-assets').remove([previousServer.icon_storage_path])
    }
    return data.publicUrl
  },

  getServerAssets: async (serverId: string, kind: ServerAsset['kind']): Promise<ServerAsset[]> => {
    const { data, error } = await supabase.from('server_assets').select('*').eq('server_id', serverId).eq('kind', kind).order('created_at')
    if (error) throw new Error(error.message)
    return data || []
  },

  uploadServerAsset: async (serverId: string, kind: ServerAsset['kind'], name: string, file: File): Promise<ServerAsset> => {
    if (kind === 'sound' && (!file.type.startsWith('audio/') || file.size > 3 * 1024 * 1024)) {
      throw new Error('Soundboard files must be audio under 3 MB.')
    }
    if (kind !== 'sound' && (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024)) {
      throw new Error('Emoji and stickers must be images under 5 MB.')
    }
    const uploadFile = kind === 'sound'
      ? file
      : await optimizeImageFile(file, {
          maxWidth: kind === 'emoji' ? 256 : 512,
          maxHeight: kind === 'emoji' ? 256 : 512,
          quality: 0.8,
        })
    if (uploadFile.size > 3 * 1024 * 1024) throw new Error('This asset is still too large after optimization.')
    const ext = uploadFile.name.split('.').pop()?.toLowerCase() || (kind === 'sound' ? 'mp3' : 'webp')
    const storagePath = `${serverId}/${kind}/${Date.now()}.${ext}`
    const { error: uploadError } = await supabase.storage.from('server-assets').upload(storagePath, uploadFile, {
      contentType: uploadFile.type,
      cacheControl: IMMUTABLE_CACHE_SECONDS,
    })
    if (uploadError) throw new Error(uploadError.message)
    const { data: publicData } = supabase.storage.from('server-assets').getPublicUrl(storagePath)
    const { data, error } = await supabase.from('server_assets').insert({
      server_id: serverId,
      kind,
      name: name.trim(),
      url: publicData.publicUrl,
      storage_path: storagePath,
    }).select('*').single()
    if (error) {
      await supabase.storage.from('server-assets').remove([storagePath])
      throw new Error(error.message)
    }
    return data
  },

  deleteServerAsset: async (asset: ServerAsset): Promise<void> => {
    const { error } = await supabase.from('server_assets').delete().eq('id', asset.id)
    if (error) throw new Error(error.message)
    await supabase.storage.from('server-assets').remove([asset.storage_path])
  },

  getServerMemberDirectory: async (serverId: string): Promise<ServerMemberDirectoryEntry[]> => {
    const { data, error } = await supabase.rpc('skool_server_member_directory', { p_server_id: serverId })
    if (error) throw new Error(error.message)
    return (data || []).map((row: any) => ({ ...row, role_ids: row.role_ids || [] }))
  },

  kickServerMember: async (serverId: string, userId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_kick_server_member', { p_server_id: serverId, p_user_id: userId })
    if (error) throw new Error(error.message)
  },

  getServerInvites: async (serverId: string): Promise<ServerInvite[]> => {
    const { data, error } = await supabase.from('server_invites').select('code, created_by, uses, max_uses, expires_at, revoked, created_at').eq('server_id', serverId).order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    return data || []
  },

  updateServerInvite: async (
    serverId: string,
    oldCode: string,
    newCode: string,
    expiresInHours: number | null = -1,
  ): Promise<string> => {
    const { data, error } = await supabase.rpc('skool_update_server_invite', {
      p_server_id: serverId,
      p_old_code: oldCode,
      p_new_code: newCode.trim().toLowerCase(),
      p_expires_in_hours: expiresInHours,
    })
    if (error) throw new Error(error.message)
    return data as string
  },

  deleteServerInvite: async (serverId: string, code: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_delete_server_invite', {
      p_server_id: serverId,
      p_code: code,
    })
    if (error) throw new Error(error.message)
  },

  getServerBans: async (serverId: string): Promise<ServerBan[]> => {
    const { data, error } = await supabase.rpc('skool_server_ban_directory', { p_server_id: serverId })
    if (error) throw new Error(error.message)
    return data || []
  },

  banServerMember: async (serverId: string, username: string, reason: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_ban_server_member', { p_server_id: serverId, p_username: username, p_reason: reason })
    if (error) throw new Error(error.message)
  },

  unbanServerMember: async (serverId: string, userId: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_unban_server_member', { p_server_id: serverId, p_user_id: userId })
    if (error) throw new Error(error.message)
  },

  deleteServer: async (serverId: string): Promise<void> => {
    const [{ data: server }, { data: assets }] = await Promise.all([
      supabase.from('servers').select('icon_storage_path').eq('id', serverId).maybeSingle(),
      supabase.from('server_assets').select('storage_path').eq('server_id', serverId),
    ])
    const storagePaths = [
      ...(server?.icon_storage_path ? [server.icon_storage_path] : []),
      ...(assets || []).map(asset => asset.storage_path),
    ]
    if (storagePaths.length) {
      const { error: storageError } = await supabase.storage.from('server-assets').remove([...new Set(storagePaths)])
      if (storageError) throw new Error(`Could not remove server files: ${storageError.message}`)
    }
    const { error } = await supabase.rpc('skool_delete_server', { p_server_id: serverId })
    if (error) throw new Error(error.message)
  },

  updateServerTag: async (serverId: string, tag: string): Promise<void> => {
    const { error } = await supabase.rpc('skool_update_server_tag', {
      p_server_id: serverId,
      p_tag: tag.trim().toUpperCase() || null,
    })
    if (error) throw new Error(error.message)
  },

  getMyServerTags: async (): Promise<AccountServerTag[]> => {
    const { data, error } = await supabase.rpc('skool_my_server_tags')
    if (error) throw new Error(error.message)
    return data || []
  },

  setActiveServerTag: async (serverId: string | null): Promise<void> => {
    const { error } = await supabase.rpc('skool_set_active_server_tag', { p_server_id: serverId })
    if (error) throw new Error(error.message)
  },

  getVisibleServerTags: async (): Promise<Record<string, VisibleServerTag>> => {
    const { data, error } = await supabase.rpc('skool_visible_server_tags')
    if (error) return {}
    return Object.fromEntries((data || []).map((row: VisibleServerTag) => [row.user_id, row]))
  },

  getServerMemberIds: async (serverId: string): Promise<string[]> => {
    if (serverId === 'legacy') {
      const { data, error } = await supabase.from('profiles').select('id')
      if (error) throw new Error(error.message)
      return (data || []).map(row => row.id)
    }
    const { data, error } = await supabase.from('server_members').select('user_id').eq('server_id', serverId)
    if (error) throw new Error(error.message)
    return (data || []).map(row => row.user_id)
  },

  getChannels: async (serverId?: string) => {
    let query = supabase
      .from('channels')
      .select('*')
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
    if (serverId && serverId !== 'legacy') query = query.eq('server_id', serverId)
    const { data } = await query
    return { channels: data || [] }
  },

  addChannel: async (name: string, type: 'text' | 'voice' | 'category', description = '', serverId?: string) => {
    const clean = type === 'category'
      ? name.trim()
      : name.toLowerCase().trim().replace(/\s+/g, '-')
    const prefix = type === 'voice' ? 'voice-' : type === 'category' ? 'cat-' : ''
    const id = `${prefix}${clean.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`
    const { data, error } = await supabase
      .from('channels')
      .insert({ id, name: clean, description, type, read_only: false, ...(serverId && serverId !== 'legacy' ? { server_id: serverId } : {}) })
      .select()
      .single()
    if (error) throw new Error(error.message)
    return { channel: data }
  },

  setReadOnly: async (channelId: string, readOnly: boolean) => {
    const { error } = await supabase
      .from('channels')
      .update({ read_only: readOnly })
      .eq('id', channelId)
    if (error) throw new Error(error.message)
  },

  updateChannelSettings: async (channelId: string, name: string, description: string, readOnly: boolean) => {
    const { error } = await supabase
      .from('channels')
      .update({ name: name.trim(), description: description.trim(), read_only: readOnly })
      .eq('id', channelId)
    if (error) throw new Error(error.message)
  },

  updateChannelPosition: async (channelId: string, position: number) => {
    await supabase.from('channels').update({ position }).eq('id', channelId)
  },

  updateChannelCategory: async (channelId: string, categoryId: string | null) => {
    await supabase.from('channels').update({ category_id: categoryId }).eq('id', channelId)
  },

  renameChannel: async (channelId: string, name: string) => {
    const { error } = await supabase.from('channels').update({ name }).eq('id', channelId)
    if (error) throw new Error(error.message)
  },

  updateChannelIcon: async (channelId: string, icon: string) => {
    const { error } = await supabase.from('channels').update({ icon }).eq('id', channelId)
    if (error) throw new Error(error.message)
  },

  uploadMessageMedia: async (file: File): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      throw new Error('Choose an image or video file.')
    }
    const isVideo = file.type.startsWith('video/')
    const sourceLimit = isVideo ? 12 : 10
    if (file.size > sourceLimit * 1024 * 1024) throw new Error(`Media must be under ${sourceLimit} MB.`)
    const uploadFile = isVideo
      ? file
      : await optimizeImageFile(file, { maxWidth: 1600, maxHeight: 1600, quality: 0.78 })
    if (!isVideo && uploadFile.size > 2 * 1024 * 1024) throw new Error('This image is still too large after optimization.')
    const ext = uploadFile.name.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'webp')
    const path = `chat/${user.id}/${Date.now()}.${ext}`
    const { error } = await supabase.storage
      .from('avatars')
      .upload(path, uploadFile, {
        upsert: false,
        contentType: uploadFile.type,
        cacheControl: IMMUTABLE_CACHE_SECONDS,
      })
    if (error) throw new Error(error.message)
    const { data } = supabase.storage.from('avatars').getPublicUrl(path)
    return data.publicUrl
  },

  uploadMessageImage: async (file: File): Promise<string> => api.uploadMessageMedia(file),

  deleteUploadedMessageMedia: async (url: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    try {
      const pathname = new URL(url).pathname
      const marker = '/storage/v1/object/public/avatars/'
      const markerIndex = pathname.indexOf(marker)
      if (markerIndex === -1) return
      const path = decodeURIComponent(pathname.slice(markerIndex + marker.length))
      if (!path.startsWith(`chat/${user.id}/`)) return
      await supabase.storage.from('avatars').remove([path])
    } catch {
      // Cleanup is best effort and must not interrupt composing a message.
    }
  },

  getRoles: async (serverId?: string): Promise<ServerRole[]> => {
    let query = supabase
      .from('roles')
      .select('id, name, color, position, is_default, manage_channels, manage_messages, create_invites, manage_roles, manage_server, administrator')
      .order('position', { ascending: false })
    if (serverId && serverId !== 'legacy') query = query.eq('server_id', serverId)
    const { data, error } = await query
    if (error && (error.code === '42703' || error.message.includes('column'))) {
      let fallback = supabase
        .from('roles')
        .select('id, name, color, position, is_default, manage_channels, manage_messages')
        .order('position', { ascending: false })
      if (serverId && serverId !== 'legacy') fallback = fallback.eq('server_id', serverId)
      const fallbackResult = await fallback
      if (fallbackResult.error) throw new Error(fallbackResult.error.message)
      return (fallbackResult.data || []).map(role => ({
        ...role,
        create_invites: false,
        manage_roles: false,
        manage_server: false,
        administrator: false,
      }))
    }
    if (error) throw new Error(error.message)
    return data || []
  },

  createRole: async (name: string, color: string, serverId: string): Promise<ServerRole> => {
    const { data, error } = await supabase
      .from('roles')
      .insert({ name: name.trim(), color, ...(serverId !== 'legacy' ? { server_id: serverId } : {}) })
      .select('id, name, color, position, is_default, manage_channels, manage_messages, create_invites, manage_roles, manage_server, administrator')
      .single()
    if (error) throw new Error(error.message)
    return data
  },

  updateRole: async (roleId: string, updates: Partial<Pick<ServerRole, 'name' | 'color' | 'manage_channels' | 'manage_messages' | 'create_invites' | 'manage_roles' | 'manage_server' | 'administrator'>>) => {
    const { error } = await supabase.from('roles').update(updates).eq('id', roleId)
    if (error) throw new Error(error.message)
  },

  deleteRole: async (roleId: string) => {
    const { error } = await supabase.from('roles').delete().eq('id', roleId).eq('is_default', false)
    if (error) throw new Error(error.message)
  },

  getRoleMembers: async (roleId: string): Promise<{ userId: string; username: string; displayName: string }[]> => {
    const { data: assignments, error } = await supabase.from('user_roles').select('user_id').eq('role_id', roleId)
    if (error) throw new Error(error.message)
    const ids = (assignments || []).map(row => row.user_id)
    if (!ids.length) return []
    const { data, error: profileError } = await supabase.from('profiles').select('id, username, display_name').in('id', ids)
    if (profileError) throw new Error(profileError.message)
    return (data || []).map(row => ({ userId: row.id, username: row.username, displayName: row.display_name || row.username }))
  },

  assignRoleByUsername: async (roleId: string, username: string) => {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', username.toLowerCase().replace(/^@/, ''))
      .maybeSingle()
    if (profileError || !profile) throw new Error('Username not found.')
    const { error } = await supabase.from('user_roles').insert({ role_id: roleId, user_id: profile.id })
    if (error && error.code !== '23505') throw new Error(error.message)
  },

  removeRoleMember: async (roleId: string, userId: string) => {
    const { error } = await supabase.from('user_roles').delete().eq('role_id', roleId).eq('user_id', userId)
    if (error) throw new Error(error.message)
  },

  getChannelPermissionOverrides: async (channelId: string): Promise<ChannelPermissionOverride[]> => {
    const { data, error } = await supabase
      .from('channel_permission_overrides')
      .select('channel_id, role_id, can_view, can_send')
      .eq('channel_id', channelId)
    if (error) throw new Error(error.message)
    return data || []
  },

  setChannelPermissionOverride: async (
    channelId: string,
    roleId: string,
    canView: boolean | null,
    canSend: boolean | null,
  ) => {
    if (canView === null && canSend === null) {
      const { error } = await supabase.from('channel_permission_overrides').delete().eq('channel_id', channelId).eq('role_id', roleId)
      if (error) throw new Error(error.message)
      return
    }
    const { error } = await supabase.from('channel_permission_overrides').upsert({
      channel_id: channelId,
      role_id: roleId,
      can_view: canView,
      can_send: canSend,
    })
    if (error) throw new Error(error.message)
  },

  canSendToChannel: async (channelId: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc('skool_channel_permission', {
      p_channel_id: channelId,
      p_permission: 'send',
    })
    if (error) return true
    return data === true
  },

  hasServerPermission: async (permission: 'manage_channels' | 'manage_messages' | 'create_invites' | 'manage_roles' | 'manage_server', serverId?: string): Promise<boolean> => {
    const { data, error } = serverId
      ? await supabase.rpc('skool_has_server_permission_for', { p_permission: permission, p_server_id: serverId })
      : await supabase.rpc('skool_has_server_permission', { p_permission: permission })
    if (error) return false
    return data === true
  },

  deleteChannel: async (channelId: string) => {
    const { error } = await supabase.from('channels').delete().eq('id', channelId)
    if (error) throw new Error(error.message)
  },

  deleteMessage: async (messageId: string) => {
    const { data: message } = await supabase
      .from('messages')
      .select('content')
      .eq('id', messageId)
      .maybeSingle()
    const attachments = message?.content?.matchAll(/\[attachment:([^\]]+)\]/g)
    if (attachments) {
      await Promise.all([...attachments].map(match => api.deleteUploadedMessageMedia(match[1])))
    }
    const { error } = await supabase.from('messages').delete().eq('id', messageId)
    if (error) throw new Error(error.message)
  },

  editMessage: async (messageId: string, content: string) => {
    const { error } = await supabase
      .from('messages')
      .update({ content: content.trim(), edited_at: new Date().toISOString() })
      .eq('id', messageId)
    if (error) throw new Error(error.message)
  },

  getMessageReactions: async (messageIds: string[]): Promise<MessageReaction[]> => {
    if (!messageIds.length) return []
    const { data, error } = await supabase
      .from('message_reactions')
      .select('message_id, user_id, emoji, created_at')
      .in('message_id', messageIds)
      .order('created_at', { ascending: true })
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('schema cache')) return []
      throw new Error(error.message)
    }
    return data || []
  },

  addMessageReaction: async (messageId: string, emoji: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: user.id, emoji })
    if (error && error.code !== '23505') {
      if (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('schema cache')) {
        throw new Error('Message reactions are not set up yet. Run the message reactions SQL migration in Supabase.')
      }
      throw new Error(error.message)
    }
  },

  removeMessageReaction: async (messageId: string, emoji: string): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('message_id', messageId)
      .eq('user_id', user.id)
      .eq('emoji', emoji)
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('schema cache')) {
        throw new Error('Message reactions are not set up yet. Run the message reactions SQL migration in Supabase.')
      }
      throw new Error(error.message)
    }
  },

  getMessages: async (channelId: string) => {
    // Fetch the latest history window, not the first 200 messages ever sent.
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('channel_id', channelId)
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) throw new Error(error.message)
    return { messages: (data || []).reverse() }
  },

  getSkoolReals: async (): Promise<SkoolReal[]> => {
    const { data, error } = await supabase
      .from('skool_reals')
      .select(`
        id, user_id, username, video_url, video_source, youtube_video_id, processing_status, caption, created_at,
        skool_real_likes(user_id),
        skool_real_comments(
          id, user_id, username, content, created_at, parent_comment_id,
          skool_real_comment_likes(user_id)
        )
      `)
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)

    const userIds = [...new Set((data || []).map(row => row.user_id))]
    let profiles: any[] = []
    if (userIds.length) {
      const fullProfiles = await supabase
        .from('profiles')
        .select('id, display_name, avatar_color, avatar_emoji, avatar_url, bio, banner_color, banner_url, created_at, is_admin, is_owner, is_verified')
        .in('id', userIds)
      if (fullProfiles.error) {
        const fallback = await supabase
          .from('profiles')
          .select('id, display_name, avatar_color, avatar_emoji, avatar_url, bio, banner_color, created_at, is_admin, is_owner, is_verified')
          .in('id', userIds)
        profiles = (fallback.data || []).map(row => ({ ...row, banner_url: null }))
      } else {
        profiles = fullProfiles.data || []
      }
    }

    const { data: viewData } = await supabase.rpc('skool_real_view_counts')
    const viewCounts = new Map(
      ((viewData || []) as { real_id: string; view_count: number | string }[])
        .map(row => [row.real_id, Number(row.view_count)]),
    )
    const profileMap = new Map(profiles.map(row => [row.id, row]))

    return (data || []).map((row: any) => ({
      id: row.id,
      user_id: row.user_id,
      username: row.username,
      video_url: row.video_url,
      video_source: row.video_source || 'supabase',
      youtube_video_id: row.youtube_video_id || null,
      processing_status: row.processing_status || 'ready',
      caption: row.caption || '',
      created_at: row.created_at,
      likes: (row.skool_real_likes || []).map((like: { user_id: string }) => like.user_id),
      comments: [...(row.skool_real_comments || [])]
        .map((comment: any) => ({
          id: comment.id,
          user_id: comment.user_id,
          username: comment.username,
          content: comment.content,
          created_at: comment.created_at,
          parent_comment_id: comment.parent_comment_id ?? null,
          likes: (comment.skool_real_comment_likes || []).map((like: { user_id: string }) => like.user_id),
        }))
        .sort(
          (a: SkoolRealComment, b: SkoolRealComment) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        ),
      views: viewCounts.get(row.id) || 0,
      author: (() => {
        const author = profileMap.get(row.user_id)
        return {
          displayName: author?.display_name ?? '',
          avatarColor: author?.avatar_color ?? undefined,
          avatarEmoji: author?.avatar_emoji ?? undefined,
          avatarUrl: author?.avatar_url ?? undefined,
          bio: author?.bio ?? '',
          bannerColor: author?.banner_color ?? '#B3241F',
          bannerUrl: author?.banner_url ?? undefined,
          createdAt: author?.created_at,
          isAdmin: author?.is_admin ?? false,
          isOwner: author?.is_owner ?? false,
          isVerified: author?.is_verified ?? false,
        }
      })(),
    }))
  },

  recordSkoolRealView: async (realId: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc('skool_record_real_view', { p_real_id: realId })
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('schema cache')) return false
      throw new Error(error.message)
    }
    return data === true
  },

  getLatestSkoolRealForUser: async (userId: string): Promise<SkoolRealPreview | null> => {
    const { data, error } = await supabase
      .from('skool_reals')
      .select('id, user_id, video_url, youtube_video_id, caption, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') return null
      throw new Error(error.message)
    }
    if (!data) return null

    const { data: viewData } = await supabase.rpc('skool_real_view_counts')
    const count = ((viewData || []) as { real_id: string; view_count: number | string }[])
      .find(row => row.real_id === data.id)

    return {
      ...data,
      caption: data.caption || '',
      views: count ? Number(count.view_count) : 0,
    }
  },

  createSkoolReal: async (
    file: File,
    caption: string,
    onProgress?: (percent: number, stage: 'uploading' | 'processing') => void,
  ): Promise<void> => {
    const allowedTypes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']
    if (!allowedTypes.includes(file.type.toLowerCase())) throw new Error('Choose an MP4, WebM, MOV, or M4V video.')
    if (file.size > 512 * 1024 * 1024) throw new Error('Videos must be 512 MB or smaller.')

    const session = await callYouTubeServer<{ job_id: string; upload_url: string }>('/create-upload', {
      method: 'POST',
      body: JSON.stringify({
        file_name: file.name,
        content_type: file.type,
        file_size: file.size,
        caption: caption.trim(),
      }),
    })
    onProgress?.(0, 'uploading')
    const uploaded = await new Promise<{ id: string }>((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('PUT', session.upload_url)
      request.setRequestHeader('Content-Type', file.type)
      request.upload.onprogress = event => {
        if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100), 'uploading')
      }
      request.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again.'))
      request.onabort = () => reject(new Error('The upload was canceled.'))
      request.onload = () => {
        if (request.status < 200 || request.status >= 300) {
          reject(new Error('YouTube could not receive this video. Try again.'))
          return
        }
        try {
          const result = JSON.parse(request.responseText)
          if (!result.id) throw new Error()
          resolve(result)
        } catch {
          reject(new Error('YouTube did not return a video ID.'))
        }
      }
      request.send(file)
    })
    onProgress?.(100, 'processing')
    await callYouTubeServer('/complete-upload', {
      method: 'POST',
      body: JSON.stringify({ job_id: session.job_id, video_id: uploaded.id }),
    })
  },

  deleteSkoolReal: async (realId: string, videoUrl: string, youtubeVideoId?: string | null): Promise<void> => {
    if (youtubeVideoId) {
      await callYouTubeServer(`/real/${encodeURIComponent(realId)}`, { method: 'DELETE' })
      return
    }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')

    const { data, error } = await supabase
      .from('skool_reals')
      .delete()
      .eq('id', realId)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('You can only delete your own SKOOLreals.')

    try {
      const pathname = new URL(videoUrl).pathname
      const marker = '/storage/v1/object/public/skoolreals/'
      const markerIndex = pathname.indexOf(marker)
      if (markerIndex !== -1) {
        const storagePath = decodeURIComponent(pathname.slice(markerIndex + marker.length))
        if (storagePath) await supabase.storage.from('skoolreals').remove([storagePath])
      }
    } catch {
      // The post is already deleted; a failed media cleanup should not restore it.
    }
  },

  refreshSkoolRealProcessingStatus: async (
    realId: string,
  ): Promise<'processing' | 'ready' | 'failed'> => {
    const result = await callYouTubeServer<{ processing_status: 'processing' | 'ready' | 'failed' }>(
      `/status/${encodeURIComponent(realId)}`,
    )
    return result.processing_status
  },

  setSkoolRealLike: async (realId: string, liked: boolean): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const query = liked
      ? supabase.from('skool_real_likes').insert({ real_id: realId, user_id: user.id })
      : supabase.from('skool_real_likes').delete().eq('real_id', realId).eq('user_id', user.id)
    const { error } = await query
    if (error && error.code !== '23505') throw new Error(error.message)
  },

  addSkoolRealComment: async (realId: string, content: string, username: string, parentCommentId?: string | null): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const clean = content.trim()
    if (!clean) return
    const { error } = await supabase.from('skool_real_comments').insert({
      real_id: realId,
      user_id: user.id,
      username,
      content: clean,
      parent_comment_id: parentCommentId || null,
    })
    if (error) throw new Error(error.message)
  },

  setSkoolRealCommentLike: async (commentId: string, liked: boolean): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const query = liked
      ? supabase.from('skool_real_comment_likes').insert({ comment_id: commentId, user_id: user.id })
      : supabase.from('skool_real_comment_likes').delete().eq('comment_id', commentId).eq('user_id', user.id)
    const { error } = await query
    if (error && error.code !== '23505') throw new Error(error.message)
  },

  getSettings: async (): Promise<Record<string, unknown> | null> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const { data } = await supabase.from('profiles').select('ui_settings').eq('id', user.id).maybeSingle()
    return data?.ui_settings ?? null
  },

  saveSettings: async (settings: Record<string, unknown>): Promise<void> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    await supabase.from('profiles').update({ ui_settings: settings }).eq('id', user.id)
  },

  getAIKey: async (): Promise<string | null> => {
    const { data, error } = await supabase.from('app_config').select('value').eq('key', 'ai_api_key').maybeSingle()
    if (error) throw new Error(error.message)
    return data?.value ?? null
  },

  setAIKey: async (value: string) => {
    const { error } = await supabase.from('app_config').upsert({ key: 'ai_api_key', value, updated_at: new Date().toISOString() })
    if (error) throw new Error(error.message)
  },

  getOpenRouterKey: async (): Promise<string | null> => {
    const { data, error } = await supabase.from('app_config').select('value').eq('key', 'openrouter_api_key').maybeSingle()
    if (error) throw new Error(error.message)
    return data?.value ?? null
  },

  setOpenRouterKey: async (value: string) => {
    const { error } = await supabase.from('app_config').upsert({ key: 'openrouter_api_key', value, updated_at: new Date().toISOString() })
    if (error) throw new Error(error.message)
  },

  getAIRooms: async (): Promise<AIRoom[]> => {
    await supabase.rpc('skool_cleanup_inactive_ai_rooms')
    const { data, error } = await supabase
      .from('ai_rooms')
      .select('id, name, created_by, created_at, last_activity_at')
      .order('last_activity_at', { ascending: false })
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('schema cache')) {
        throw new Error('SKOOLAI rooms are not set up yet. Run the latest full SQL setup in Supabase.')
      }
      throw new Error(error.message)
    }
    return data || []
  },

  createAIRoom: async (name: string): Promise<AIRoom> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const clean = name.trim()
    if (!clean || clean.length > 60) throw new Error('Room names must be between 1 and 60 characters.')
    const { data, error } = await supabase
      .from('ai_rooms')
      .insert({ name: clean, created_by: user.id })
      .select('id, name, created_by, created_at, last_activity_at')
      .single()
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || error.message.includes('schema cache')) {
        throw new Error('SKOOLAI rooms are not set up yet. Run the latest full SQL setup in Supabase.')
      }
      throw new Error(error.message)
    }
    return data
  },

  deleteAIRoom: async (roomId: string): Promise<void> => {
    const { error } = await supabase.from('ai_rooms').delete().eq('id', roomId)
    if (error) throw new Error(error.message)
  },

  getAIRoomMessages: async (roomId: string): Promise<AIRoomMessage[]> => {
    const { data, error } = await supabase
      .from('ai_room_messages')
      .select('id, room_id, user_id, username, role, content, created_at')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) throw new Error(error.message)
    return ([...(data || [])] as AIRoomMessage[]).reverse()
  },

  sendAIRoomMessage: async (
    roomId: string,
    content: string,
    username: string,
    role: 'user' | 'assistant' = 'user',
  ): Promise<AIRoomMessage> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    const clean = content.trim()
    if (!clean) throw new Error('Message cannot be empty.')
    const { data, error } = await supabase
      .from('ai_room_messages')
      .insert({ room_id: roomId, user_id: user.id, username, role, content: clean })
      .select('id, room_id, user_id, username, role, content, created_at')
      .single()
    if (error) throw new Error(error.message)
    return data as AIRoomMessage
  },

  sendMessage: async (channelId: string, content: string, username?: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')
    let uname = username
    if (!uname) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('username')
        .eq('id', user.id)
        .single()
      if (!profile) throw new Error('Profile not found')
      uname = profile.username
    }
    const { error } = await supabase
      .from('messages')
      .insert({ channel_id: channelId, user_id: user.id, username: uname, content: content.trim() })
    if (error) throw new Error(error.message)
    return { message: { id: `local-${Date.now()}`, channel_id: channelId, user_id: user.id, username: uname!, content: content.trim(), created_at: new Date().toISOString() } }
  },
}
