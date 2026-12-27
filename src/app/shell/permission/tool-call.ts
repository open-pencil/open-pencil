import * as v from 'valibot'

import { isRecord } from '@open-pencil/std/records'

import { mcpToolNameParts, toolNameWords } from '@/app/integrations/mcp/names'

import type { toolCallSchema } from './schema'

export type ToolCall = v.InferOutput<typeof toolCallSchema>

/** What the person is asked about, shown as itself rather than as the call's input. */
export type ToolCallSubject =
  | { kind: 'command'; command: string }
  | { kind: 'files'; action: 'change' | 'delete' | 'read'; paths: string[] }
  | { kind: 'page'; url: string }
  | { kind: 'plan'; plan: string }
  | { kind: 'tool'; fields: ToolCallField[] }

/**
 * A field's value as the person reads it: text as itself, a number, `true`, `false`, or `null` as
 * a literal, a list of text item by item, and any other list or object as indented JSON, which
 * keeps `true` apart from `"true"`.
 */
export type ToolCallValue =
  | { kind: 'text'; text: string }
  | { kind: 'literal'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'json'; json: string }

/** One field of a call's input. */
export interface ToolCallField {
  name: string
  value: ToolCallValue
}

/** The tool a call runs, as the person reads its name, and the MCP server that offers it. */
export interface ToolCallTool {
  name: string
  /** The title exactly as the agent gave it, which two tools of one readable name do not share. */
  title: string
  server: string | null
}

export interface ToolCallSummary {
  subject: ToolCallSubject
  /** What the agent said the call is for, when it said. */
  reason: string | null
  /** The tool, named from the call's title; null when the agent gave none. */
  tool: ToolCallTool | null
}

/** What a call of an ACP kind does to the files it names, if it touches files. */
function fileAction(kind: string): 'change' | 'delete' | 'read' | null {
  switch (kind) {
    case 'edit':
    case 'move':
      return 'change'
    case 'delete':
      return 'delete'
    case 'read':
      return 'read'
    default:
      return null
  }
}

const textContentSchema = v.object({
  type: v.literal('content'),
  content: v.object({ type: v.literal('text'), text: v.pipe(v.string(), v.nonEmpty()) })
})

function stringAt(input: unknown, key: string): string | null {
  if (!isRecord(input)) return null
  const value = input[key]
  return typeof value === 'string' && value.trim() ? value : null
}

function reasonOf(call: ToolCall): string | null {
  for (const part of call.content ?? []) {
    const text = v.safeParse(textContentSchema, part)
    if (text.success) return text.output.content.text
  }
  return stringAt(call.rawInput, 'description')
}

function isLiteral(value: unknown): value is number | boolean | null {
  return value === null || typeof value === 'number' || typeof value === 'boolean'
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

/** A value as the person reads it (`ToolCallValue`). */
function valueOf(value: unknown): ToolCallValue {
  if (isText(value)) return { kind: 'text', text: value }
  if (isLiteral(value)) return { kind: 'literal', text: String(value) }
  if (Array.isArray(value) && value.length > 0 && value.every(isText)) {
    return { kind: 'list', items: value }
  }
  // Parsed input holds no `undefined`, which JSON would drop, but an agent's own object might.
  if (value === undefined) return { kind: 'literal', text: 'undefined' }
  return { kind: 'json', json: JSON.stringify(value, null, 2) }
}

/**
 * A call's input as named fields of text, as the person is asked about it. An input that is not an
 * object, such as a list or a single value, shows as one field.
 */
export function toolCallFields(input: unknown): ToolCallField[] {
  if (input === undefined || input === null) return []
  if (!isRecord(input)) return [{ name: 'input', value: valueOf(input) }]
  return Object.entries(input).map(([name, value]) => ({ name, value: valueOf(value) }))
}

/**
 * The tool a call runs, from its title: an MCP server's tool by its own name and the server's, as
 * Claude Code titles one `mcp__<server>__<tool>`, and an identifier as words.
 */
function toolOf(call: ToolCall): ToolCallTool | null {
  const title = call.title?.trim()
  if (!title) return null
  const parts = mcpToolNameParts(title)
  if (!parts) return { name: toolNameWords(title), title, server: null }
  // Agents spell a server's name with `_` for spaces and other characters a tool name refuses.
  return { name: toolNameWords(parts.tool), title, server: parts.server.replace(/_/g, ' ') }
}

/** The input's fields; the description is shown as the reason instead. */
function fieldsOf(input: unknown): ToolCallField[] {
  return toolCallFields(input).filter((field) => !isRecord(input) || field.name !== 'description')
}

function subjectOf(call: ToolCall): ToolCallSubject {
  const input = call.rawInput
  const kind = call.kind ?? 'other'
  // A command shows ahead of a plan the call also carries, so what runs is never hidden.
  const command = kind === 'execute' ? stringAt(input, 'command') : undefined
  if (command) return { kind: 'command', command }
  // Only a switch out of planning asks about a plan: any other tool may take a `plan` of its own.
  const plan = kind === 'switch_mode' ? stringAt(input, 'plan') : null
  if (plan) return { kind: 'plan', plan }
  if (kind === 'execute' && call.title) return { kind: 'command', command: call.title }
  if (kind === 'fetch') {
    const url = stringAt(input, 'url')
    if (url) return { kind: 'page', url }
  }
  const action = fileAction(kind)
  if (action) {
    const paths = call.locations?.map((location) => location.path) ?? []
    const path = stringAt(input, 'file_path') ?? stringAt(input, 'path')
    if (paths.length === 0 && path) paths.push(path)
    if (paths.length > 0) return { kind: 'files', action, paths }
  }
  return { kind: 'tool', fields: fieldsOf(input) }
}

/** What a tool call does, as the permission window puts it to the person. */
export function summarizeToolCall(call: ToolCall): ToolCallSummary {
  const subject = subjectOf(call)
  const reason = reasonOf(call)
  // Claude Code also sends a plan as the call's text, which would show it again as one
  // unformatted paragraph above it; an explanation of its own still shows.
  const repeatsPlan = subject.kind === 'plan' && reason?.trim() === subject.plan.trim()
  return { subject, reason: repeatsPlan ? null : reason, tool: toolOf(call) }
}
