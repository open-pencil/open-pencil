import { lastAssistantMessageIsCompleteWithApprovalResponses } from 'ai'
import { markRaw, type Ref } from 'vue'

import { reportSubmissionError, type SubmissionErrorOptions } from '@/app/ai/chat/submission/errors'
import type { ChatInstance } from '@/app/ai/chat/submission/types'
import { waitsInLastReply } from '@/app/ai/chat/tool-calls/approval'

interface ApprovalOptions extends SubmissionErrorOptions {
  chat: Ref<ChatInstance | null>
  ensureChat: () => Promise<ChatInstance | null>
  flush?: () => Promise<void>
  clearFailure: () => void
}

type ContinueTurn = (chat: ChatInstance, send: () => Promise<void>) => Promise<void>

/**
 * Allows or denies a tool call the last reply waits on, and once every call it waits on is
 * answered, sends the reply on. A reopened conversation has no live chat yet; answering makes it.
 * `begin` starts the operation once the chat is idle, and says whether a newer one took over.
 */
export async function answerToolCall(
  options: ApprovalOptions,
  continueTurn: ContinueTurn,
  { approvalId, approved }: { approvalId: string; approved: boolean },
  begin: () => () => boolean
): Promise<void> {
  const status = options.chat.value?.status ?? 'ready'
  if (status === 'streaming' || status === 'submitted') return
  const current = begin()
  options.clearFailure()
  try {
    const chat = await options.ensureChat()
    if (!chat || !current()) return
    options.chat.value = markRaw(chat)
    // The conversation may have moved on while the chat was made.
    if (!waitsInLastReply(chat.messages, approvalId)) return
    await chat.addToolApprovalResponse({ id: approvalId, approved })
    if (!lastAssistantMessageIsCompleteWithApprovalResponses({ messages: chat.messages })) return
    await continueTurn(chat, () => chat.sendMessage().catch(() => undefined))
  } catch (error) {
    reportSubmissionError(options, error)
  } finally {
    await options.flush?.().catch(() => undefined)
  }
}
