import { getToolName, isToolUIPart, type UIMessage } from 'ai'
import * as v from 'valibot'

import { toolChangesDocument, type ToolDef } from '@open-pencil/core/tools'

import { messageMetadata } from '@/app/ai/chat/metadata'

import codingAgentPrompt from './coding-agent.md?raw'
import prompt from './prompt.md?raw'

/** What the Design model is told after its instructions while Plan mode is on. */
export const PLAN_MODE_PROMPT = prompt.trim()

/**
 * What a coding agent is told after its instructions: a plan the person approves in the agent's
 * own Plan mode goes on the canvas as a spec, where the agent chooses, before it builds.
 */
export const CODING_AGENT_PLAN_PROMPT = codingAgentPrompt.trim()

/** The tools that read and write a plan, offered in Plan mode whether or not Settings enables them. */
const SPEC_TOOLS = new Set(['create_spec', 'get_spec', 'set_spec', 'edit_spec'])

/**
 * Whether Plan mode offers a tool: one that changes nothing in the document, or one of the spec
 * tools the plan is written with. A tool outside OpenPencil's own, such as a skill's, changes no
 * layers, so it stays.
 */
export function offeredWhilePlanning(name: string, defs: ReadonlyMap<string, ToolDef>): boolean {
  if (SPEC_TOOLS.has(name)) return true
  const def = defs.get(name)
  return !def || !toolChangesDocument(def)
}

/** Whether Plan mode adds `name` though Settings leaves it off. */
export function isPlanTool(name: string): boolean {
  return SPEC_TOOLS.has(name)
}

/** The metadata of a reply written in Plan mode. */
export const PLAN_REPLY_METADATA = { plan: true } as const

const planMetadataSchema = v.object({ plan: v.literal(true) })

/** Whether the reply was written in Plan mode. */
export function isPlanReply(message: UIMessage): boolean {
  return message.role === 'assistant' && v.is(planMetadataSchema, messageMetadata(message))
}

const specIdSchema = v.object({ id: v.string() })

/** The spec a call of a spec tool wrote: the one it created, or the one it changed. */
function writtenSpec(part: UIMessage['parts'][number]): string | null {
  if (!isToolUIPart(part) || part.state !== 'output-available') return null
  const name = getToolName(part)
  if (name === 'create_spec') {
    const output = v.safeParse(specIdSchema, part.output)
    return output.success ? output.output.id : null
  }
  if (name === 'set_spec' || name === 'edit_spec') {
    // A refusal is returned as `{ error }`, which names no spec.
    if (v.is(v.object({ error: v.unknown() }), part.output)) return null
    const input = v.safeParse(specIdSchema, part.input)
    return input.success ? input.output.id : null
  }
  return null
}

/** The spec a Plan mode reply wrote its plan in, the last one it wrote; null for any other reply. */
export function planSpecOf(message: UIMessage): string | null {
  if (!isPlanReply(message)) return null
  for (const part of message.parts.toReversed()) {
    const id = writtenSpec(part)
    if (id) return id
  }
  return null
}
