import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import * as v from 'valibot'

import type { ACPAgentID } from '@open-pencil/core/constants'

import { agentModeKind } from './modes'
import { AGENT_CHOICE_CATEGORIES, type AgentChoices, type SessionChoices } from './options'

/** A plan an agent put to the person, and the tool call that asked. */
export interface AgentPlan {
  toolCallId: string
  markdown: string
}

const planInputSchema = v.object({ plan: v.pipe(v.string(), v.trim(), v.nonEmpty()) })

/**
 * The plan a tool call puts to the person, as Claude Code's leaving Plan mode carries it in its
 * input's `plan`; the permission window shows the same (`src/app/shell/permission/tool-call.ts`).
 */
export function proposedPlan(update: SessionUpdate): AgentPlan | null {
  if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update')
    return null
  const input = v.safeParse(planInputSchema, update.rawInput)
  return input.success ? { toolCallId: update.toolCallId, markdown: input.output.plan } : null
}

/**
 * Whether the values `moved` take the session out of Plan mode, as approving its plan does: an
 * option was on a plan mode and moved to another.
 */
export function leavesPlanMode(
  agent: ACPAgentID,
  before: SessionChoices,
  moved: AgentChoices
): boolean {
  return AGENT_CHOICE_CATEGORIES.some((category) => {
    const now = moved[category]
    const was = before[category]?.current
    return (
      now !== undefined &&
      was !== undefined &&
      agentModeKind(agent, category, was) === 'plan' &&
      agentModeKind(agent, category, now) !== 'plan'
    )
  })
}
