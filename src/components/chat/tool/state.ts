import { getToolName } from 'ai'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'

/** `approval`: the call waits for the person to allow it; `denied`: they did not. */
export type ToolDisplayState = 'pending' | 'approval' | 'denied' | 'done' | 'error'

export type ToolStateInput = {
  toolName: string
  state: string
  output?: unknown
}

export function isMCPToolName(toolName: string): boolean {
  return toolName.startsWith('mcp__')
}

/** A result naming an error; `error: null`, as agents send for success, is not one. */
function hasErrorOutput(output: unknown): boolean {
  return (
    typeof output === 'object' &&
    output !== null &&
    'error' in output &&
    output.error !== null &&
    output.error !== undefined
  )
}

export function classifyToolState({ toolName, state, output }: ToolStateInput): ToolDisplayState {
  if (state === 'output-error' || (state === 'output-available' && hasErrorOutput(output))) {
    return 'error'
  }

  if (
    isMCPToolName(toolName) &&
    state === 'output-available' &&
    typeof output === 'object' &&
    output !== null &&
    'content' in output &&
    Array.isArray(output.content)
  ) {
    return 'isError' in output && output.isError === true ? 'error' : 'done'
  }

  if (state === 'output-available') return 'done'
  if (state === 'approval-requested') return 'approval'
  if (state === 'output-denied') return 'denied'
  return 'pending'
}

/** A chat tool call's display state. */
export function toolCallState(part: ToolCallPart): ToolDisplayState {
  return classifyToolState({ toolName: getToolName(part), state: part.state, output: part.output })
}
