import { attentionOf } from '@/app/ai/chat/attention'
import { openDocumentChat } from '@/app/ai/chat/document'
import type { EditorStore } from '@/app/editor/session'

/** What a document's tab shows about its agent, most urgent first. */
export type AgentActivity = 'needs-you' | 'failed' | 'working' | 'finished'

/** What the tab of `store`'s document shows about its agent, or null when there is nothing. */
export function agentActivity(store: EditorStore): AgentActivity | null {
  const attention = attentionOf(store)
  if (attention.waiting.size > 0) return 'needs-you'
  if (attention.unseen === 'failed') return 'failed'
  const status = openDocumentChat(store)?.chat.value?.status
  if (status === 'submitted' || status === 'streaming') return 'working'
  return attention.unseen
}
