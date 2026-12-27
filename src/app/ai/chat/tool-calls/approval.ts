import { isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'

import type { ToolCallPart } from './display'

export type WaitingToolCallPart = Extract<ToolCallPart, { state: 'approval-requested' }>

/** The calls in a reply that wait for the person to allow or deny them. */
export function pendingApprovals(message: UIMessage): WaitingToolCallPart[] {
  return message.parts.filter(
    (part): part is WaitingToolCallPart => isToolUIPart(part) && part.state === 'approval-requested'
  )
}

/**
 * Whether `approvalId` waits in the conversation's last reply. One from an earlier reply was
 * passed over by the message after it, and the model no longer sees that call.
 */
export function waitsInLastReply(messages: readonly UIMessage[], approvalId: string): boolean {
  const last = messages.at(-1)
  return (
    last?.role === 'assistant' &&
    pendingApprovals(last).some((part) => part.approval.id === approvalId)
  )
}
