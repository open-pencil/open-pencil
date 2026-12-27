import { lastAssistantMessageIsCompleteWithApprovalResponses } from 'ai'
import { computed, markRaw, ref, type Ref } from 'vue'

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
 * The submission's operations: the newest one's number, a new one started, and whether a message
 * is on its way, which goes first and whose reply passes the waiting calls over.
 */
interface Operations {
  latest(): number
  start(): number
  busy(): boolean
}

const isBusy = (chat: ChatInstance | null) =>
  chat?.status === 'streaming' || chat?.status === 'submitted'

/**
 * Allows or denies a tool call the last reply waits on, and once every call it waits on is
 * answered, sends the reply on, unless `current` says a newer operation took over. A reopened
 * conversation has no live chat yet; answering makes it.
 */
async function answerToolCall(
  options: ApprovalOptions,
  continueTurn: ContinueTurn,
  { approvalId, approved }: { approvalId: string; approved: boolean },
  current: () => boolean
): Promise<void> {
  if (!current() || isBusy(options.chat.value)) return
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
  }
}

/**
 * Answers tool calls one at a time, so two answers never make two chats or both send the reply
 * on. Answers given together share one operation, so one never takes over from another; a newer
 * operation, such as a message sent or another conversation opened, drops those not given yet.
 */
export function createToolCallAnswers(
  options: ApprovalOptions,
  continueTurn: ContinueTurn,
  operations: Operations
) {
  let queue = Promise.resolve()
  let shared: number | null = null
  /** How many answers are given and not done yet; a compaction waits until none are. */
  const answering = ref(0)
  async function answer(approvalId: string, approved: boolean): Promise<void> {
    // An answer never takes over from a message or reply on its way.
    if (operations.busy() || isBusy(options.chat.value)) return
    if (shared !== operations.latest()) shared = operations.start()
    const version = shared
    const current = () => version === operations.latest()
    answering.value++
    queue = queue
      .then(() => answerToolCall(options, continueTurn, { approvalId, approved }, current))
      // Done once the reply went on: a message sent while the conversation saves compacts first.
      .finally(() => answering.value--)
      // In the chain, so a save that throws at once cannot reject the queue and stop later answers.
      .then(() => options.flush?.())
      .catch(() => undefined)
    await queue
  }
  return { answer, answering: computed(() => answering.value > 0) }
}
