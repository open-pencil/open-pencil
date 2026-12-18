import * as v from 'valibot'

export const AGENT_STEP_LIMIT_MIN = 1
export const AGENT_STEP_LIMIT_MAX = 1000

export const agentStepLimitSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(AGENT_STEP_LIMIT_MIN),
  v.maxValue(AGENT_STEP_LIMIT_MAX)
)

/** What an agent's own tool call does, as the chat titles it; see `AgentStep`. */
export const AGENT_STEP_ACTIONS = [
  'command',
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'fetch',
  'think',
  'mode',
  'image',
  'other'
] as const

/**
 * An agent's own tool call as its reply keeps it in the call's `toolMetadata`: what kind of work
 * it is and the files it names, so the chat titles it without the agent's own wording.
 */
export const agentStepSchema = v.object({
  action: v.picklist(AGENT_STEP_ACTIONS),
  paths: v.optional(v.array(v.string()))
})
