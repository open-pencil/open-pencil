import { getToolName } from 'ai'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'

/**
 * `approval`: the call waits for the person to allow it; `denied`: they did not. `recovered`: the
 * call failed and the reply went on past it, so the failure is a detail rather than an error.
 */
export type ToolDisplayState = 'pending' | 'approval' | 'denied' | 'done' | 'error' | 'recovered'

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

/**
 * The failed calls of a run that the reply went on past: every one but the run's last, and the
 * last too when `followed`, as when the reply wrote or did more after the run. A failure nothing
 * followed yet, whether the reply stopped there or has not moved on, stays an error.
 */
export function recoveredFailures(parts: readonly ToolCallPart[], followed: boolean): Set<string> {
  const recovered = new Set<string>()
  parts.forEach((part, index) => {
    const last = index === parts.length - 1
    if ((!last || followed) && toolCallState(part) === 'error') recovered.add(part.toolCallId)
  })
  return recovered
}
