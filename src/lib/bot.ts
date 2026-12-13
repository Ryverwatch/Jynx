import { api } from './api'

const SYSTEM_PROMPT = `You are SKOOL AI, a friendly and helpful AI assistant embedded in SKOOLchat, a school community chat app.
You help students with questions, homework, creative projects, and general conversation.
Be encouraging, age-appropriate, concise, and supportive. Keep responses under 300 words unless more detail is truly needed.
Never generate harmful, inappropriate, or offensive content.
When reply context is provided, read the replied-to message and answer with that context in mind.`

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
]

const OPENROUTER_MODELS = [
  'openrouter/free',
  'meta-llama/llama-3.3-70b-instruct:free',
]

export type AIProvider = 'groq' | 'openrouter'

async function resolveApiKey(provider: AIProvider): Promise<string | null> {
  try {
    const key = provider === 'openrouter' ? await api.getOpenRouterKey() : await api.getAIKey()
    if (key) return key
  } catch { /* app_config table may not exist yet */ }
  return localStorage.getItem(provider === 'openrouter' ? 'skoolchat_openrouter_key' : 'skoolchat_ai_key')
}

export interface AIReplyContext {
  username: string
  content: string
}

export interface AIConversationMessage {
  role: 'user' | 'assistant'
  content: string
  username?: string
}

export async function getSkoolAIResponse(
  message: string,
  username: string,
  replyContext?: AIReplyContext,
  provider: AIProvider = 'groq',
  conversation: AIConversationMessage[] = [],
): Promise<string> {
  const apiKey = await resolveApiKey(provider)
  if (!apiKey) {
    const providerName = provider === 'openrouter' ? 'OpenRouter' : 'Groq'
    return `SKOOL AI error: No ${providerName} API key is configured. An admin or owner can add one in Settings → Admin → SkoolAI.`
  }

  const userPrompt = replyContext
    ? `${username} replied to ${replyContext.username}'s message.\n\nReplied-to message:\n${replyContext.content}\n\n${username}'s reply:\n${message}`
    : `${username} says: ${message}`

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30000)
  const providerName = provider === 'openrouter' ? 'OpenRouter' : 'Groq'
  const endpoint = provider === 'openrouter'
    ? 'https://openrouter.ai/api/v1/chat/completions'
    : 'https://api.groq.com/openai/v1/chat/completions'
  const models = provider === 'openrouter' ? OPENROUTER_MODELS : GROQ_MODELS
  try {
    let lastModelError = ''
    for (const model of models) {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'authorization': `Bearer ${apiKey.trim()}`,
          'content-type': 'application/json',
          ...(provider === 'openrouter' ? {
            'HTTP-Referer': window.location.origin,
            'X-Title': 'SKOOLchat',
          } : {}),
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          max_tokens: 512,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            ...conversation.slice(-20).map(item => ({
              role: item.role,
              content: item.role === 'user' && item.username
                ? `${item.username} says: ${item.content}`
                : item.content,
            })),
            { role: 'user', content: userPrompt },
          ],
        }),
      })

      if (res.ok) {
        const data = await res.json()
        return data.choices?.[0]?.message?.content || '(no response)'
      }

      const err = await res.json().catch(() => ({}))
      const message = err?.error?.message || `API error ${res.status}`
      const modelUnavailable = res.status === 404 || /model.*(does not exist|not found|access|decommissioned)/i.test(message)
      if (!modelUnavailable) return `SKOOL AI error: ${message}`
      lastModelError = message
    }
    return `SKOOL AI error: No supported ${providerName} model is available. ${lastModelError}`
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return `SKOOL AI error: ${providerName} took too long to respond.`
    return `SKOOL AI error: ${error instanceof Error ? error.message : `Could not reach ${providerName}.`}`
  } finally {
    window.clearTimeout(timeout)
  }
}

export function containsSkoolAIMention(content: string): boolean {
  return /@skoolai\b/i.test(content)
}
