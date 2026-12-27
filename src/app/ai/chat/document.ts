import type { Chat } from '@ai-sdk/vue'
import type { ChatTransport, UIMessage } from 'ai'
import { inject, onScopeDispose, provide, ref, shallowReactive, shallowRef } from 'vue'
import type { InjectionKey, ShallowRef } from 'vue'

import { resumingAgent } from '@/app/ai/agents/acp/session'
import { createConversationHistory } from '@/app/ai/chat/history/controller'
import { conversationTitle } from '@/app/ai/chat/history/title'
import { createChatQueue } from '@/app/ai/chat/queue'
import { createChatSessionManager } from '@/app/ai/chat/session'
import {
  credentialsReady,
  isACPProvider,
  isConfigured,
  isHarnessProvider,
  providerID,
  registerAIChatEffects
} from '@/app/ai/chat/storage'
import { createChatChoices, type ChatChoices } from '@/app/ai/chat/thinking'
import { designModelProfile } from '@/app/ai/models'
import { followTurnUndo } from '@/app/ai/reply/undo'
import type { EditorStore } from '@/app/editor/active-store'

/** Settings every chat's transport reads, and those only Pi reads when its session starts. */
const revisions = { transport: ref(0), harness: ref(0) }
registerAIChatEffects({
  transport: () => revisions.transport.value++,
  harness: () => revisions.harness.value++
})

/** The test bridge's transport, which every document's chat uses while it is set. */
let overrideTransport: (() => ChatTransport<UIMessage>) | null = null

/**
 * A document's AI chat: its conversations, the live chat and the agent it runs, the messages
 * waiting for it, and the composer's choices. It belongs to the document's tab, not to the panel
 * showing it, so a reply goes on while another tab is in front; it ends when the tab closes.
 */
export interface DocumentChat {
  store: EditorStore
  history: ReturnType<typeof createConversationHistory<Chat<UIMessage>>>
  session: ReturnType<typeof createChatSessionManager>
  queue: ReturnType<typeof createChatQueue>
  choices: ChatChoices
  /** The chat the panel shows and sends through, which outlives the panel. */
  chat: ShallowRef<Chat<UIMessage> | null>
  /**
   * What keeps the waiting messages waiting, read by whichever panel shows the chat: a change of
   * conversation in progress, and sends still opening the chat.
   */
  pending: { switching: boolean; sends: number }
}

// Reactive, so what reads a document's chat without opening one sees it when it opens.
const chats = shallowReactive(new Map<EditorStore, DocumentChat>())

/** The chat of `store`'s document if it has one; reading it never opens one. */
export function openDocumentChat(store: EditorStore): DocumentChat | null {
  return chats.get(store) ?? null
}

function createDocumentChat(store: EditorStore): DocumentChat {
  const choices = createChatChoices()
  const queue = createChatQueue()
  const session = createChatSessionManager({
    isConfigured,
    isACPProvider,
    isHarnessProvider,
    providerID,
    credentialsReady,
    store,
    choices,
    queue,
    revisions
  })
  if (overrideTransport) session.setOverrideTransport(overrideTransport)
  const history = createConversationHistory({
    profileId: () => designModelProfile.value?.id ?? null,
    getEditor: () => store,
    ensureChat: session.ensureChat,
    resetChat: session.resetChat,
    backend: () => {
      if (isACPProvider.value) return 'acp'
      return isHarnessProvider.value ? 'harness' : 'direct'
    },
    resumingAgent: () => resumingAgent(providerID.value),
    title: conversationTitle
  })
  const chat = shallowRef<Chat<UIMessage> | null>(null)
  followTurnUndo({ chat, flush: history.flush })
  return { store, history, session, queue, choices, chat, pending: { switching: false, sends: 0 } }
}

/**
 * The chat of `store`'s document, made the first time it is asked for. It lives in the store's
 * effect scope: closing the tab saves the conversation, stops its reply, and ends its agent.
 */
export function documentChat(store: EditorStore): DocumentChat {
  const existing = chats.get(store)
  if (existing) return existing
  const created = store.runInScope(() => {
    const documentChat = createDocumentChat(store)
    onScopeDispose(() => {
      chats.delete(store)
      // Waiting messages go with the tab, their image previews too.
      documentChat.queue.clearQueuedMessages()
      void documentChat.history.dispose().catch(() => undefined)
    })
    return documentChat
  })
  // A disposed store has no scope to run in; its chat is never kept.
  if (!created) return createDocumentChat(store)
  chats.set(store, created)
  return created
}

/** Saves every open document's conversation; with `stop`, stops their replies and agents too. */
export async function settleDocumentChats(stop: boolean): Promise<void> {
  await Promise.allSettled(
    [...chats.values()].map(({ history }) => (stop ? history.dispose() : history.flush()))
  )
}

/** Has every document's chat, open now or later, use `factory`'s transport; null restores them. */
export function overrideDocumentChatTransports(
  factory: (() => ChatTransport<UIMessage>) | null
): void {
  overrideTransport = factory
  for (const { session } of chats.values()) session.setOverrideTransport(factory)
}

const DOCUMENT_CHAT: InjectionKey<DocumentChat> = Symbol('open-pencil-document-chat')
const CHAT_CHOICES: InjectionKey<ChatChoices> = Symbol('open-pencil-chat-choices')

/** Gives the panel's components its document's chat and composer choices. */
export function provideDocumentChat(chat: DocumentChat): void {
  provide(DOCUMENT_CHAT, chat)
  provide(CHAT_CHOICES, chat.choices)
}

/** The chat the panel shows; only inside a `ChatPanel`. */
export function useDocumentChat(): DocumentChat {
  const chat = inject(DOCUMENT_CHAT, null)
  if (!chat) throw new Error('useDocumentChat() is used outside a chat panel')
  return chat
}

/** Composer choices of the chat a control belongs to; stories provide their own. */
export function useChatChoices(): ChatChoices {
  const choices = inject(CHAT_CHOICES, null)
  if (!choices) throw new Error('useChatChoices() is used outside a chat panel')
  return choices
}

/** For stories that render composer controls without a chat panel. */
export function provideChatChoices(choices: ChatChoices): void {
  provide(CHAT_CHOICES, choices)
}
