import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import type { UIMessageChunk } from 'ai'
import { isEmptyObject, omit } from 'es-toolkit'
import * as v from 'valibot'

import { OPEN_PENCIL_MCP_SERVER } from '@open-pencil/core/constants'
import { appendAll } from '@open-pencil/std/arrays'
import type { JSONObject } from '@open-pencil/std/json'
import { isRecord } from '@open-pencil/std/records'

import { createReplyStream, type AgentStep, type ReplyToolCall } from '@/app/ai/reply/stream'

type ToolCallReport = Extract<SessionUpdate, { sessionUpdate: 'tool_call' | 'tool_call_update' }>

/**
 * How a tool call shows in the chat. OpenPencil's own MCP tools take their plain names, input,
 * and result, as the built-in chat's do; another server's tools keep the MCP `mcp__server__tool`
 * form and result.
 */
type ToolKind = 'own' | 'mcp' | 'agent'

interface ToolIdentity {
  name: string
  kind: ToolKind
  /** The call's arguments, when the agent wraps them as Codex does. */
  input?: unknown
  /** What the agent's own tool does, from the kind and files its report names. */
  step?: AgentStep
}

const OWN_PREFIX = `mcp__${OPEN_PENCIL_MCP_SERVER}__`
const GROK_OWN_PREFIX = `${OPEN_PENCIL_MCP_SERVER}__`
const ANTIGRAVITY_OWN_TITLE = `Run mcp_${OPEN_PENCIL_MCP_SERVER}_`
const OPENCODE_OWN_TITLE = `${OPEN_PENCIL_MCP_SERVER}_`
/** The tool OpenPencil's MCP server gives agents that defer tools; see `ACPAgentDef.defersMCPTools`. */
const CALL_TOOL = 'call_mcp_tool'
const callToolInputSchema = v.object({
  toolName: v.string(),
  arguments: v.optional(v.record(v.string(), v.unknown()))
})

const codexMCPInputSchema = v.object({
  server: v.string(),
  tool: v.string(),
  arguments: v.optional(v.unknown())
})
/** Codex's `{ result, error }`; both keys are always there, and an array is never one. */
const codexMCPOutputSchema = v.pipe(
  v.custom<Record<string, unknown>>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      'result' in value &&
      'error' in value
  ),
  v.object({ result: v.unknown(), error: v.unknown() })
)
const claudeMetaSchema = v.object({ claudeCode: v.object({ toolName: v.string() }) })
const cursorMCPInputSchema = v.object({
  providerIdentifier: v.string(),
  toolName: v.string(),
  args: v.optional(v.unknown())
})
const grokMetaSchema = v.object({ 'x.ai/tool': v.object({ name: v.literal('use_tool') }) })
const grokMCPInputSchema = v.object({ tool_name: v.string(), tool_input: v.optional(v.unknown()) })
/** Grok Build's MCP result: the tool's text, under `OkayOutput` or, for a failure, `Error`. */
const grokMCPOutputSchema = v.object({
  type: v.literal('MCP'),
  output: v.union([v.object({ OkayOutput: v.string() }), v.object({ Error: v.string() })]),
  is_error: v.optional(v.boolean())
})
/** What an OpenCode script ran: each call as `<server>.<tool>`, or the plain name of a built-in one. */
const opencodeScriptSchema = v.object({
  metadata: v.object({
    toolCalls: v.optional(
      v.array(v.object({ tool: v.string(), input: v.optional(v.record(v.string(), v.unknown())) })),
      []
    ),
    error: v.optional(v.boolean(), false)
  })
})
/** OpenCode's output holds details about the call; its result is the report's content. */
const opencodeOutputSchema = v.union([
  v.strictObject({
    metadata: v.record(v.string(), v.unknown()),
    output: v.optional(v.string()),
    attachments: v.optional(v.unknown()),
    error: v.optional(v.string())
  }),
  v.strictObject({ error: v.string() })
])
const inputObjectSchema = v.record(v.string(), v.unknown())
const mcpResultSchema = v.object({
  content: v.array(v.unknown()),
  isError: v.optional(v.boolean())
})
const textBlockSchema = v.object({ type: v.literal('text'), text: v.string() })
const imageBlockSchema = v.object({
  type: v.literal('image'),
  data: v.string(),
  mimeType: v.string()
})
const imageContentSchema = v.object({ type: v.literal('content'), content: imageBlockSchema })
const jsonObjectSchema = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))
const errorMessageSchema = v.object({ message: v.string() })

/** Codex reports an MCP call with its server, tool, and arguments as the input. */
function codexIdentity(update: ToolCallReport): ToolIdentity | null {
  const input = v.safeParse(codexMCPInputSchema, update.rawInput)
  if (!input.success || update.title !== `mcp.${input.output.server}.${input.output.tool}`) {
    return null
  }
  const { server, tool } = input.output
  return server === OPEN_PENCIL_MCP_SERVER
    ? { name: tool, kind: 'own', input: input.output.arguments ?? {} }
    : { name: `mcp__${server}__${tool}`, kind: 'mcp', input: input.output.arguments ?? {} }
}

/** Claude's adapter names the SDK tool, `mcp__server__tool` for an MCP one, in its metadata. */
function claudeIdentity(update: ToolCallReport): ToolIdentity | null {
  const meta = v.safeParse(claudeMetaSchema, update._meta)
  if (!meta.success) return null
  const { toolName } = meta.output.claudeCode
  if (toolName.startsWith(OWN_PREFIX)) {
    return { name: toolName.slice(OWN_PREFIX.length), kind: 'own' }
  }
  return toolName.startsWith('mcp__') ? { name: toolName, kind: 'mcp' } : null
}

/** Cursor names an MCP call's server and tool, with the arguments, in its input. */
function cursorIdentity(update: ToolCallReport): ToolIdentity | null {
  const input = v.safeParse(cursorMCPInputSchema, update.rawInput)
  if (!input.success) return null
  const { providerIdentifier: server, toolName: tool, args } = input.output
  return server === OPEN_PENCIL_MCP_SERVER
    ? { name: tool, kind: 'own', input: args ?? {} }
    : { name: `mcp__${server}__${tool}`, kind: 'mcp', input: args ?? {} }
}

/** Grok Build calls every MCP tool through its `use_tool`, naming it `server__tool`. */
function grokIdentity(update: ToolCallReport): ToolIdentity | null {
  if (!v.is(grokMetaSchema, update._meta)) return null
  const input = v.safeParse(grokMCPInputSchema, update.rawInput)
  if (!input.success) return null
  const { tool_name: name, tool_input: args } = input.output
  return name.startsWith(GROK_OWN_PREFIX)
    ? { name: name.slice(GROK_OWN_PREFIX.length), kind: 'own', input: args ?? {} }
    : { name: `mcp__${name}`, kind: 'mcp', input: args ?? {} }
}

/**
 * Antigravity CLI titles an MCP call `Run mcp_<server>_<tool>` and adds a `toolSummary` of its own
 * to the input. Server and tool names may hold underscores, so only OpenPencil's server, whose
 * name is known, splits off; another server's calls keep the agent's title.
 */
function antigravityIdentity(update: ToolCallReport): ToolIdentity | null {
  if (!update.title?.startsWith(ANTIGRAVITY_OWN_TITLE)) return null
  const name = update.title.slice(ANTIGRAVITY_OWN_TITLE.length)
  const parsed = v.safeParse(inputObjectSchema, update.rawInput)
  const input = parsed.success ? omit(parsed.output, ['toolSummary']) : {}
  // A deferred tool runs through the server's `call_mcp_tool`; show the tool it ran.
  const called = name === CALL_TOOL ? v.safeParse(callToolInputSchema, input) : null
  if (called?.success) {
    return { name: called.output.toolName, kind: 'own', input: called.output.arguments ?? {} }
  }
  return { name, kind: 'own', input }
}

/** The chat's action for each ACP tool kind; `other` and kinds ACP adds later stay `other`. */
const STEP_ACTIONS: Partial<Record<string, AgentStep['action']>> = {
  execute: 'command',
  read: 'read',
  edit: 'edit',
  delete: 'delete',
  move: 'move',
  search: 'search',
  fetch: 'fetch',
  think: 'think',
  switch_mode: 'mode'
}

/** The title Codex gives an image its own image generator draws, a call of kind `other`. */
const CODEX_IMAGE_TITLE = 'Image generation'

/** What an agent's own call does, by its ACP kind, with the files it names. */
function agentStep(update: ToolCallReport): AgentStep {
  const kind = update.kind ?? 'other'
  const action =
    kind === 'other' && update.title === CODEX_IMAGE_TITLE
      ? 'image'
      : (STEP_ACTIONS[kind] ?? 'other')
  const paths = update.locations?.map((location) => location.path) ?? []
  return paths.length > 0 ? { action, paths } : { action }
}

/**
 * A step whose kind or files an update names anew, as Claude's adapter sends them late. An update
 * without a title is read with the call's own, so it keeps what the title told.
 */
function updatedStep(step: AgentStep, update: ToolCallReport, title: string): AgentStep {
  const action = update.kind
    ? agentStep({ ...update, title: update.title ?? title }).action
    : step.action
  const paths = update.locations?.map((location) => location.path) ?? step.paths
  return paths && paths.length > 0 ? { action, paths } : { action }
}

/**
 * OpenCode 1 titles an MCP call `<server>_<tool>`. As with Antigravity's, only OpenPencil's
 * server splits off.
 */
function opencodeIdentity(update: ToolCallReport): ToolIdentity | null {
  return update.title?.startsWith(OPENCODE_OWN_TITLE)
    ? { name: update.title.slice(OPENCODE_OWN_TITLE.length), kind: 'own' }
    : null
}

/** Whether a call is a running OpenCode 2 script, the `execute` tool its model calls MCP tools through. */
function startsScript(update: ToolCallReport): boolean {
  return update.name === 'execute' && identify(update).kind === 'agent' && !isFinished(update)
}

/**
 * A finished script as the chat shows it: as the MCP tool it called when it called just that one,
 * otherwise as the script. OpenCode reports a script that failed as completed, with `error` set.
 */
function finishedScript(update: ToolCallReport): {
  update: ToolCallReport
  identity: ToolIdentity
} {
  const script: ToolIdentity = {
    name: update.title || 'execute',
    kind: 'agent',
    step: agentStep(update)
  }
  const ran = v.safeParse(opencodeScriptSchema, update.rawOutput)
  if (!ran.success) return { update, identity: script }
  const { toolCalls, error } = ran.output.metadata
  const reported: ToolCallReport = error ? { ...update, status: 'failed' } : update
  const call = toolCalls.length === 1 ? toolCalls.at(0) : undefined
  const dot = call?.tool.indexOf('.') ?? -1
  if (!call || dot <= 0) return { update: reported, identity: script }
  const server = call.tool.slice(0, dot)
  const tool = call.tool.slice(dot + 1)
  const input = call.input ?? {}
  const identity: ToolIdentity =
    server === OPEN_PENCIL_MCP_SERVER
      ? { name: tool, kind: 'own', input }
      : { name: `mcp__${server}__${tool}`, kind: 'mcp', input }
  return { update: reported, identity }
}

function identify(update: ToolCallReport): ToolIdentity {
  return (
    codexIdentity(update) ??
    claudeIdentity(update) ??
    cursorIdentity(update) ??
    grokIdentity(update) ??
    antigravityIdentity(update) ??
    opencodeIdentity(update) ?? {
      name: update.title || 'unknown',
      kind: 'agent',
      step: agentStep(update)
    }
  )
}

/** Whether a tool call goes to OpenPencil's own MCP server. */
export function isOwnToolCall(update: ToolCallReport): boolean {
  return identify(update).kind === 'own'
}

function isFinished(update: ToolCallReport): boolean {
  return update.status === 'completed' || update.status === 'failed'
}

/**
 * A call that names neither its tool nor its input, as Cursor's first report of every call does,
 * waits for the update that does, since a tool part keeps the name it starts with.
 */
function waitsForIdentity(update: ToolCallReport, identity: ToolIdentity): boolean {
  return identity.kind === 'agent' && isEmptyObject(update.rawInput ?? {}) && !isFinished(update)
}

/** A tool's text and image blocks, as MCP returns them and Claude's adapter passes them on. */
function contentBlocks(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value
  const result = v.safeParse(mcpResultSchema, value)
  return result.success ? result.output.content : null
}

function blockText(blocks: unknown[]): string | undefined {
  const texts = blocks.flatMap((block) => {
    const text = v.safeParse(textBlockSchema, block)
    return text.success ? [text.output.text] : []
  })
  return texts.length > 0 ? texts.join('\n') : undefined
}

/**
 * An OpenPencil tool's result as the built-in chat holds it: the JSON object the tool returned,
 * with an exported image as `base64` and `mimeType`.
 */
function ownToolOutput(blocks: unknown[]): unknown {
  const text = blockText(blocks)
  const output: Record<string, unknown> = {}
  if (text !== undefined) {
    const parsed = v.safeParse(jsonObjectSchema, text)
    Object.assign(output, parsed.success ? parsed.output : { text })
  }
  for (const block of blocks) {
    const image = v.safeParse(imageBlockSchema, block)
    if (image.success) {
      output.base64 = image.output.data
      output.mimeType = image.output.mimeType
    }
  }
  return output
}

/** An OpenPencil tool reports a failure as `{ "error": … }` text. */
function ownToolError(blocks: unknown[]): string | undefined {
  const text = blockText(blocks)
  if (text === undefined) return undefined
  const parsed = v.safeParse(jsonObjectSchema, text)
  return parsed.success && typeof parsed.output.error === 'string' ? parsed.output.error : text
}

function errorText(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  const error = v.safeParse(errorMessageSchema, value)
  return error.success ? error.output.message : undefined
}

/** The text and images a report shows as the call's content. */
function reportedBlocks(update: ToolCallReport): unknown[] {
  return (update.content ?? []).flatMap((item) => (item.type === 'content' ? [item.content] : []))
}

type ToolResult = { ok: true; output: unknown } | { ok: false; errorText: string }

const FAILED = 'Tool call failed'

/**
 * An MCP call's result, unwrapped from Codex's `{ result, error }`, Grok Build's text, or
 * OpenCode's content, or the error it reports.
 */
function mcpOutcome(update: ToolCallReport): ToolResult {
  if (v.is(opencodeOutputSchema, update.rawOutput)) {
    return { ok: true, output: { content: reportedBlocks(update) } }
  }
  const grok = v.safeParse(grokMCPOutputSchema, update.rawOutput)
  if (grok.success) {
    const { output } = grok.output
    const text = 'OkayOutput' in output ? output.OkayOutput : output.Error
    const isError = grok.output.is_error === true || 'Error' in output
    return { ok: true, output: { content: [{ type: 'text', text }], isError } }
  }
  const codex = v.safeParse(codexMCPOutputSchema, update.rawOutput)
  if (!codex.success) return { ok: true, output: update.rawOutput }
  const { error, result } = codex.output
  if (error === null || error === undefined) return { ok: true, output: result }
  return {
    ok: false,
    errorText: errorText(error) ?? textFromContent(update.content ?? undefined) ?? FAILED
  }
}

function mcpFailed(update: ToolCallReport, output: unknown): boolean {
  const result = v.safeParse(mcpResultSchema, output)
  return update.status === 'failed' || (result.success && result.output.isError === true)
}

/**
 * An agent's own tool's result, with an image it reports, such as one its image generator drew,
 * as `base64` and `mimeType` the way an OpenPencil tool returns one, so the chat shows it. A field
 * of the agent's output that repeats the image's data is left out.
 */
function agentToolOutput(update: ToolCallReport, fallback: string | undefined): unknown {
  const output = update.rawOutput ?? fallback
  const image = update.content?.flatMap((item) => {
    const parsed = v.safeParse(imageContentSchema, item)
    return parsed.success ? [parsed.output.content] : []
  })[0]
  if (!image) return output
  let fields: Record<string, unknown> = {}
  if (isRecord(output)) {
    fields = Object.fromEntries(Object.entries(output).filter(([, value]) => value !== image.data))
  } else if (typeof output === 'string') {
    fields = { text: output }
  }
  return { ...fields, base64: image.data, mimeType: image.mimeType }
}

function toolResult(update: ToolCallReport, identity: ToolIdentity): ToolResult {
  const fallback = textFromContent(update.content ?? undefined)
  if (identity.kind === 'agent') {
    if (update.status === 'failed') return { ok: false, errorText: fallback ?? FAILED }
    const described = v.is(opencodeOutputSchema, update.rawOutput) ? fallback : undefined
    return { ok: true, output: described ?? agentToolOutput(update, fallback) }
  }
  const outcome = mcpOutcome(update)
  if (!outcome.ok) return outcome
  const blocks = contentBlocks(outcome.output)
  if (mcpFailed(update, outcome.output)) {
    const reason = blocks && (identity.kind === 'own' ? ownToolError(blocks) : blockText(blocks))
    return { ok: false, errorText: reason ?? fallback ?? FAILED }
  }
  if (identity.kind === 'mcp' || !blocks) return { ok: true, output: outcome.output ?? fallback }
  return { ok: true, output: ownToolOutput(blocks) }
}

/**
 * Turns one agent turn's ACP updates into the chat's message chunks. Consecutive text or
 * thought chunks form one part, which closes when anything else arrives, so text after a tool
 * call starts a new part and a run of thoughts shows as one.
 */
export function createUpdateMapper(idPrefix: string) {
  const stream = createReplyStream(idPrefix)
  const tools = new Map<string, ToolIdentity>()
  /** Calls held back until an update identifies them, with the report they started with. */
  const unnamed = new Map<string, ToolCallReport>()
  /** Each agent call's latest input, sent again when an update changes its step. */
  const inputs = new Map<string, unknown>()
  /** Calls that have their result. */
  const finished = new Set<string>()
  /** OpenCode scripts still running, shown as scripts since only a finished one says what it called. */
  const scripts = new Set<string>()

  function callOf(id: string, identity: ToolIdentity, title: string | undefined): ReplyToolCall {
    // The agent's own tools keep its title; OpenPencil's are named by the tool.
    if (identity.kind !== 'agent') return { id, name: identity.name }
    return { id, name: identity.name, title, step: identity.step }
  }

  function resultChunks(update: ToolCallReport, identity: ToolIdentity): UIMessageChunk[] {
    if (update.status !== 'completed' && update.status !== 'failed') return []
    finished.add(update.toolCallId)
    const result = toolResult(update, identity)
    return result.ok
      ? stream.toolResult(update.toolCallId, result.output)
      : stream.toolError(update.toolCallId, result.errorText)
  }

  function startCall(
    update: ToolCallReport,
    identity: ToolIdentity,
    title: string | undefined
  ): UIMessageChunk[] {
    tools.set(update.toolCallId, identity)
    const call = callOf(update.toolCallId, identity, title)
    const chunks = stream.toolStart(call)
    const input = identity.input ?? update.rawInput
    if (input) inputs.set(update.toolCallId, input)
    // A call can arrive already finished, as Codex reports an MCP server that failed to start.
    if (input || isFinished(update)) appendAll(chunks, stream.toolInput(call, input ?? {}))
    appendAll(chunks, resultChunks(update, identity))
    return chunks
  }

  function updateCall(
    update: Extract<ToolCallReport, { sessionUpdate: 'tool_call_update' }>
  ): UIMessageChunk[] {
    const started = unnamed.get(update.toolCallId)
    if (started) {
      unnamed.delete(update.toolCallId)
      const report = {
        ...update,
        title: update.title ?? started.title,
        kind: update.kind ?? started.kind,
        locations: update.locations ?? started.locations
      }
      return startCall(update, identify(report), report.title ?? undefined)
    }
    let identity = tools.get(update.toolCallId) ?? identify(update)
    let restep = false
    // An update can name the kind or the files only now, as Claude's adapter does.
    if (identity.step && (update.kind || update.locations)) {
      identity = { ...identity, step: updatedStep(identity.step, update, identity.name) }
      tools.set(update.toolCallId, identity)
      restep = true
    }
    const chunks: UIMessageChunk[] = []
    const call = callOf(update.toolCallId, identity, undefined)
    // Claude's adapter sends a call's complete input once it has streamed in.
    if (update.rawInput && identity.input === undefined) {
      inputs.set(update.toolCallId, update.rawInput)
      appendAll(chunks, stream.toolInput(call, update.rawInput))
    } else if (restep && !finished.has(update.toolCallId)) {
      // The input it had, again, carrying the new step; a finished call keeps its result.
      appendAll(chunks, stream.toolInput(call, inputs.get(update.toolCallId) ?? {}))
    }
    appendAll(chunks, resultChunks(update, identity))
    return chunks
  }

  /** Shows a finished script's result, under the name of the MCP tool it turned out to be. */
  function finishScript(update: ToolCallReport): UIMessageChunk[] {
    const { update: report, identity } = finishedScript(update)
    if (unnamed.delete(update.toolCallId)) return startCall(report, identity, undefined)
    tools.set(update.toolCallId, identity)
    const chunks =
      identity.kind === 'agent'
        ? []
        : stream.toolInput(callOf(update.toolCallId, identity, undefined), identity.input)
    appendAll(chunks, resultChunks(report, identity))
    return chunks
  }

  function map(update: SessionUpdate): UIMessageChunk[] {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (update.content.type === 'text') {
          return stream.text(update.content.text, update.messageId ?? undefined)
        }
        console.warn('[ACP] Unhandled content type:', update.content.type)
        return []
      case 'agent_thought_chunk':
        return update.content.type === 'text' ? stream.thought(update.content.text) : []
      case 'tool_call': {
        if (!update.title) console.warn('[ACP] Tool call without title:', update.toolCallId)
        if (startsScript(update)) scripts.add(update.toolCallId)
        const identity = identify(update)
        if (waitsForIdentity(update, identity)) {
          unnamed.set(update.toolCallId, update)
          return []
        }
        return startCall(update, identity, update.title)
      }
      case 'tool_call_update':
        if (isFinished(update) && scripts.delete(update.toolCallId)) return finishScript(update)
        return updateCall(update)
      default:
        return []
    }
  }

  return { map, end: () => stream.end() }
}

export function textFromContent(content: JSONObject[] | undefined): string | undefined {
  if (!content) return undefined
  const parts: string[] = []
  for (const c of content) {
    if (c.type !== 'content') continue
    const inner = c.content as JSONObject | undefined
    if (inner?.type === 'text' && typeof inner.text === 'string') {
      parts.push(inner.text)
    }
  }
  return parts.length > 0 ? parts.join('\n') : undefined
}
