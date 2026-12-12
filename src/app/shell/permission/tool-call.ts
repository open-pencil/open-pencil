import * as v from 'valibot'

import { isRecord } from '@open-pencil/std/records'

import type { toolCallSchema } from './schema'

export type ToolCall = v.InferOutput<typeof toolCallSchema>

/** What the person is asked about, shown as itself rather than as the call's input. */
export type ToolCallSubject =
  | { kind: 'command'; command: string }
  | { kind: 'files'; action: 'change' | 'delete' | 'read'; paths: string[] }
  | { kind: 'page'; url: string }
  | { kind: 'plan'; plan: string }
  | { kind: 'tool'; fields: { name: string; value: string }[] }

/** One field of a call's input, as text. */
export type ToolCallField = Extract<ToolCallSubject, { kind: 'tool' }>['fields'][number]

export interface ToolCallSummary {
  subject: ToolCallSubject
  /** What the agent said the call is for, when it said. */
  reason: string | null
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

/**
 * A call's input as named fields of text, as the person is asked about it. An input that is not an
 * object, such as a list or a single value, shows as one field.
 */
export function toolCallFields(input: unknown): ToolCallField[] {
  if (input === undefined || input === null) return []
  if (!isRecord(input)) {
    return [{ name: 'input', value: typeof input === 'string' ? input : JSON.stringify(input) }]
  }
  return Object.entries(input).map(([name, value]) => ({
    name,
    value: typeof value === 'string' ? value : JSON.stringify(value)
  }))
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
  const plan = stringAt(input, 'plan')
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
  return { subject, reason: repeatsPlan ? null : reason }
}
