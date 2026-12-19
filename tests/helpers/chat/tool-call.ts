import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'

/** A tool call's fields, of which a test gives at least its type. */
export type ToolCallFields = Partial<ToolCallPart> & { type: `tool-${string}` }

/** A chat's tool call as a test builds it: waiting on its input to run unless it says more. */
export function toolCall(part: ToolCallFields): ToolCallPart {
  return { toolCallId: part.type, state: 'input-available', input: {}, ...part } as ToolCallPart
}
