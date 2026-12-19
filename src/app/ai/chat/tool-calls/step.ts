import { getToolName } from 'ai'
import { basename } from 'pathe'
import * as v from 'valibot'

import { OPEN_PENCIL_MCP_SERVER } from '@open-pencil/core/constants'
import type { ToolCapability } from '@open-pencil/core/tools'
import { createToolDescriptors } from '@open-pencil/mcp/tools'
import { isRecord } from '@open-pencil/std/records'
import type { MessagesOf } from '@open-pencil/vue/i18n'

import { agentStepSchema } from '@/app/ai/reply/schema'
import type { AgentStep } from '@/app/ai/reply/stream'

import { toolDisplayName, toolName, toolSummary, truncate, type ToolCallPart } from './display'

type StepMessages = MessagesOf<'ai/steps'>

/** `mcp__<server>__<tool>`; the server may hold single underscores, as Pi writes `open_pencil`. */
const MCP_NAME = /^mcp__(.+?)__(.+)$/

/** A home folder at the start of a path: `/Users/<name>`, `/home/<name>`, `C:\Users\<name>`. */
const HOME_FOLDER =
  /(^|[\s'"`(])(?:\/Users\/[^/\s'"`]+|\/home\/[^/\s'"`]+|[A-Za-z]:\\Users\\[^\\\s'"`]+)/g

/** What a call that only reads may reach, so it checks the work rather than changes anything. */
const CHECK_CAPABILITIES: ReadonlySet<ToolCapability> = new Set(['document:read', 'settings:read'])

/**
 * OpenPencil's tools that only look: they change no document, setting, or file and reach nothing
 * outside, by what each tool declares, such as `get_node`, `export_image`, and `zoom_to_fit`.
 */
const CHECK_TOOLS: ReadonlySet<string> = new Set(
  createToolDescriptors(true)
    .filter(
      (tool) =>
        tool.effect === 'read' &&
        tool.capabilities.every((capability) => CHECK_CAPABILITIES.has(capability))
    )
    .map((tool) => tool.name)
)

/** An agent's own steps that only look: reading files, searching them, and thinking. */
const CHECK_ACTIONS: ReadonlySet<AgentStep['action']> = new Set(['read', 'search', 'think'])

/** What an agent's own call does, as its reply recorded it; null for any other call. */
export function agentStepOf(part: ToolCallPart): AgentStep | null {
  const metadata = 'toolMetadata' in part ? part.toolMetadata : undefined
  if (!isRecord(metadata)) return null
  const step = v.safeParse(agentStepSchema, metadata.agentStep)
  return step.success ? step.output : null
}

/**
 * Whether a call is a coding agent's own tool, which it names by its own title; a reply recorded
 * before calls kept their step has the title as the tool's name.
 */
export function isAgentCall(part: ToolCallPart): boolean {
  if (agentStepOf(part)) return true
  return part.title !== undefined && part.title === getToolName(part)
}

/** The OpenPencil tool a call ran, as the chat, an agent, or Pi names it; null for another. */
export function ownToolName(part: ToolCallPart): string | null {
  if (isAgentCall(part)) return null
  const name = getToolName(part)
  const mcp = MCP_NAME.exec(name)
  if (!mcp) return name
  const [, server = '', tool = ''] = mcp
  return server.replaceAll('_', '-') === OPEN_PENCIL_MCP_SERVER ? tool : null
}

/** A path's file name, so a step never shows the folders above it. */
export function fileName(path: string): string {
  return basename(path) || path
}

/** Text with each home folder a path starts from written `~`, as a step title may hold one. */
export function withoutHomePaths(text: string): string {
  return text.replace(HOME_FOLDER, '$1~')
}

function stepTitle(step: AgentStep, steps: StepMessages): string | null {
  switch (step.action) {
    case 'command':
      return steps.command
    case 'read':
      return step.paths?.length === 1 ? steps.readFile : steps.readFiles
    case 'edit':
      return steps.edit
    case 'delete':
      return steps.delete
    case 'move':
      return steps.move
    case 'search':
      return steps.search
    case 'fetch':
      return steps.fetch
    case 'think':
      return steps.think
    case 'mode':
      return steps.mode
    case 'image':
      return steps.image
    default:
      return null
  }
}

/**
 * The title a call's step shows: an agent's own call by what it does (`Run a command`, not the
 * command line), with any other title it gave written without the home folder; OpenPencil's and
 * other tools by their names.
 */
export function toolStepTitle(part: ToolCallPart, steps: StepMessages): string {
  if (!isAgentCall(part)) return toolDisplayName(part)
  const step = agentStepOf(part)
  return (step && stepTitle(step, steps)) || withoutHomePaths(toolName(part))
}

export type ToolStepSummary = { kind: 'text'; text: string } | { kind: 'layers'; ids: string[] }

function stringField(input: Record<string, unknown>, field: string): string | null {
  const value = input[field]
  return typeof value === 'string' && value.trim() ? value : null
}

/**
 * What an agent's own call works on: the names of the files it names, the page it fetches, or
 * what it searches for; never a command line or an id the agent gave the call.
 */
function agentSummary(part: ToolCallPart): string {
  const input = isRecord(part.input) ? part.input : {}
  const paths = agentStepOf(part)?.paths ?? []
  const path = stringField(input, 'path') ?? stringField(input, 'file_path')
  if (paths.length === 0 && path) paths.push(path)
  if (paths.length > 0) return truncate(paths.map(fileName).join(', '))
  const text = stringField(input, 'url') ?? stringField(input, 'query')
  return text ? truncate(withoutHomePaths(text)) : ''
}

/** The layers an OpenPencil call targets by id, named in its step rather than shown as ids. */
function targetIds(input: unknown): string[] {
  if (!isRecord(input)) return []
  if (typeof input.id === 'string') return [input.id]
  if (!Array.isArray(input.ids)) return []
  return input.ids.filter((id): id is string => typeof id === 'string')
}

/**
 * What a call's step shows beside its title: text read from its input, or for an OpenPencil call
 * that names layers by id, those layers, which the step shows by name.
 */
export function toolStepSummary(part: ToolCallPart): ToolStepSummary | null {
  if (isAgentCall(part)) {
    const text = agentSummary(part)
    return text ? { kind: 'text', text } : null
  }
  const text = toolSummary(part)
  if (text) return { kind: 'text', text }
  if (ownToolName(part) === null) {
    const id = isRecord(part.input) ? stringField(part.input, 'id') : null
    return id ? { kind: 'text', text: truncate(id) } : null
  }
  const ids = targetIds(part.input)
  return ids.length > 0 ? { kind: 'layers', ids } : null
}

/**
 * Whether a call only looks, such as inspecting a layer, exporting it to check it, reading a
 * file, or an agent's own review, so its step folds into the reply's checks rather than standing
 * as a step of its own. OpenPencil's tools count by what they declare, an agent's by its ACP kind.
 */
export function isCheckStep(part: ToolCallPart): boolean {
  const step = agentStepOf(part)
  if (step) return CHECK_ACTIONS.has(step.action)
  const name = ownToolName(part)
  return name !== null && CHECK_TOOLS.has(name)
}

/** One row of a run of calls: a call, or consecutive checks folded together. */
export type ToolStepRow =
  | { kind: 'call'; part: ToolCallPart }
  | { kind: 'checks'; parts: ToolCallPart[] }

/**
 * A run of calls as rows, each run of consecutive checks in one row. A check that waits for the
 * person to allow it stands as a row of its own, so the question is never folded away.
 */
export function toolStepRows(parts: readonly ToolCallPart[]): ToolStepRow[] {
  const rows: ToolStepRow[] = []
  for (const part of parts) {
    const last = rows.at(-1)
    if (!isCheckStep(part) || part.state === 'approval-requested') rows.push({ kind: 'call', part })
    else if (last?.kind === 'checks') last.parts.push(part)
    else rows.push({ kind: 'checks', parts: [part] })
  }
  return rows
}
