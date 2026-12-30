import { Buffer } from 'node:buffer'

import type {
  CallToolResult,
  InputRequiredResult,
  McpServer,
  ToolCallback,
  ServerContext
} from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { toolInputFor } from '@open-pencil/core/tools'
import { DOCUMENT_KINDS, type DocumentKind } from '@open-pencil/scene-graph'
import { isRecord } from '@open-pencil/std/records'

import { askPath, type PathConsent } from '#mcp/consent'
import { MCP_GUIDES } from '#mcp/guides'
import type { RPCJSONObject } from '#mcp/json'
import { MAX_RESULT_BYTES, fail, ok, resultTooLargeMessage } from '#mcp/result'
import { normalizedRoots, type MCPRoots } from '#mcp/root'
import { createDocumentKindTools } from '#mcp/tool/document-kinds'
import { readFileInput, withFileInput } from '#mcp/tool/input'
import { createToolDescriptors, getMCPToolDefinitions } from '#mcp/tool/manifest'
import { toolAnnotations, type ToolDescriptor, type ToolPolicy } from '#mcp/tool/metadata'
import {
  resolveSafePath,
  withFileOutputHint,
  withoutOutputPath,
  writeToolOutput,
  writesFileOutput
} from '#mcp/tool/output'
import { isToolEnabled } from '#mcp/tool/policy'
import {
  agentNameSchema,
  automationTargetSchema,
  type RPCSender,
  sendCommand,
  splitAutomationTarget,
  withTarget
} from '#mcp/tool/rpc'
import { toolInputSchema } from '#mcp/tool/schema'
import { SELECTION_SCOPE_FILE_OUTPUT_ERROR } from '#mcp/tool/scope'

export type MCPToolSettled = (context: ServerContext) => Promise<void>

/** The app's recent files; the server keeps only those `open_document` could reach. */
const recentFilesResultSchema = v.object({
  files: v.array(v.object({ path: v.string(), name: v.string(), updated_at: v.string() }))
})

/** Who sends a session's tool calls: any MCP client, or an ACP or Pi harness chat in the app. */
export const MCP_AGENT_KINDS = ['mcp', 'acp', 'harness'] as const
export type MCPAgentKind = (typeof MCP_AGENT_KINDS)[number]

/** The session tool calls come from, so the app can show the client as an agent at work. */
export interface MCPAgentSession {
  id: string
  kind: MCPAgentKind
  resumes?: string
  /** The app chat the session belongs to, from its `x-openpencil-chat` header. */
  chat?: string
  /**
   * Whether the client loads tools only up to a total schema size, from its
   * `x-openpencil-defers-tools` header: the session gets `call_mcp_tool`, and tool schemas
   * leave out `document_id` and `page_id`, since its calls go to its chat's document.
   */
  defersTools?: boolean
}

export interface RegisterToolsOptions {
  policy: ToolPolicy
  mcpRoot?: MCPRoots | null
  sendRPC: RPCSender
  agentSession?: MCPAgentSession
  /** Transport lifecycle cleanup after tool execution, including cancellation. */
  onToolSettled?: MCPToolSettled
  /** Asked before a tool reads or writes a file its caller named. */
  pathConsent?: PathConsent
}

function descriptorByName(descriptors: readonly ToolDescriptor[]): Map<string, ToolDescriptor> {
  return new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]))
}

/**
 * The id the agent gave a call in its own conversation, which an app chat shows it under: Codex
 * sends it as `callId`, Claude Code as `claudecode/toolUseId`.
 */
function agentCallId(meta: Record<string, unknown> | undefined): string | undefined {
  const id = meta?.callId ?? meta?.['claudecode/toolUseId']
  return typeof id === 'string' && id.length > 0 && id.length <= 128 ? id : undefined
}

export function registerTools(mcpServer: McpServer, options: RegisterToolsOptions): void {
  const { policy, sendRPC, agentSession } = options
  // Sent with each tool call: the session, the client's name once it has introduced itself, the
  // name the call gave its agent, and for an app chat's agent, the chat and the call's id in it.
  const agent = (
    context: { mcpReq: { _meta?: Record<string, unknown> } },
    args: Record<string, unknown> = {}
  ) => {
    if (!agentSession) return undefined
    const session = {
      session: agentSession.id,
      resumes: agentSession.resumes,
      kind: agentSession.kind,
      client: mcpServer.server.getClientVersion()?.name,
      name: typeof args.agent_name === 'string' ? args.agent_name : undefined
    }
    if (!agentSession.chat) return session
    return { ...session, chat: agentSession.chat, call: agentCallId(context.mcpReq._meta) }
  }
  const resolvedRoot = normalizedRoots(options.mcpRoot)
  const consent = askPath(options.pathConsent, () => mcpServer.server.getClientVersion()?.name)
  const descriptors = descriptorByName(createToolDescriptors(resolvedRoot !== null))
  const callable = new Map<string, CallableTool>()
  const register = <InputArgs extends v.GenericSchema>(
    name: string,
    toolOptions: { description?: string; inputSchema: InputArgs; advertised?: v.GenericSchema },
    handler: ToolCallback<ReturnType<typeof toolInputSchema<InputArgs>>>
  ) => {
    const descriptor = descriptors.get(name)
    if (!descriptor) throw new Error(`Missing MCP tool descriptor for "${name}"`)
    if (!isToolEnabled(descriptor, policy)) return undefined
    callable.set(name, {
      input: toolOptions.inputSchema,
      run: async (args, context) => handler(args, context)
    })
    return mcpServer.registerTool(
      name,
      {
        description: toolOptions.description ?? descriptor.description,
        inputSchema: toolInputSchema(toolOptions.inputSchema, toolOptions.advertised),
        annotations: toolAnnotations(descriptor.effect),
        _meta: { 'openpencil/capabilities': descriptor.capabilities }
      },
      async (args, context) => {
        try {
          return await handler(args, context)
        } finally {
          await options.onToolSettled?.(context)
        }
      }
    )
  }

  // The tools that take no argument but the name every tool takes.
  const nameOnly = v.strictObject(agentNameSchema)
  const canWriteFiles = resolvedRoot !== null
  const kindTools = createDocumentKindTools(sendRPC)
  for (const def of getMCPToolDefinitions()) {
    const input = toolInputFor(def, 'mcp')
    const entries = resolvedRoot ? withFileInput(def.name, input.entries) : input.entries
    const registered = register(
      def.name,
      {
        description: def.description,
        inputSchema: v.strictObject({ ...entries, ...automationTargetSchema }),
        // Still accepted, but every byte counts for a client that loads tools up to a size.
        advertised: agentSession?.defersTools ? v.strictObject(entries) : undefined
      },
      async (args: Record<string, unknown>, context) => {
        try {
          const { target, args: toolArgs } = splitAutomationTarget(args)
          const filePath =
            writesFileOutput(def.name) && typeof toolArgs.path === 'string' ? toolArgs.path : null
          if (policy.scope === 'selection' && filePath !== null) {
            return fail(new Error(SELECTION_SCOPE_FILE_OUTPUT_ERROR))
          }
          const appArgs = resolvedRoot
            ? await readFileInput(def.name, toolArgs, resolvedRoot, consent(def.name, 'read'))
            : withoutOutputPath(def.name, toolArgs)
          const call = {
            ...target,
            name: def.name,
            args: appArgs,
            agent: agent(context, args),
            // A client limited to the selection says so, whatever the server's own scope.
            ...(policy.scope === 'selection' ? { scope: policy.scope } : {})
          }
          const result = await sendRPC({ command: 'tool', args: call }, context.mcpReq.signal)
          const res = result as { ok?: boolean; result?: unknown; error?: string }
          if (res.ok === false) return fail(new Error(res.error))
          // A script returns whatever it likes, a number or a name included.
          if (!isRecord(res.result)) return ok(res.result ?? null, def.name)
          const r = res.result
          if (filePath && resolvedRoot) {
            const written = await writeToolOutput(
              def.name,
              r,
              filePath,
              resolvedRoot,
              // What the export wrote, which decides the files the app lets it write unasked.
              consent(def.name, 'write', typeof r.mimeType === 'string' ? r.mimeType : undefined)
            )
            if (written) return written
          }
          // Only an image goes back as one; a PDF stays base64 in the JSON result, as described.
          if ('base64' in r && typeof r.mimeType === 'string' && r.mimeType.startsWith('image/')) {
            const base64 = String(r.base64)
            const bytes = Buffer.byteLength(base64, 'utf8')
            if (bytes > MAX_RESULT_BYTES) {
              return fail(
                new Error(
                  resultTooLargeMessage(
                    `Image from "${def.name}"`,
                    bytes,
                    'Export a smaller region or lower the scale/resolution.'
                  )
                )
              )
            }
            return {
              content: [
                {
                  type: 'image' as const,
                  data: base64,
                  mimeType: r.mimeType
                }
              ]
            }
          }
          return ok(withFileOutputHint(def.name, r, canWriteFiles), def.name)
        } catch (e) {
          return fail(e)
        }
      }
    )
    if (registered && def.documentKinds) kindTools.add(registered, def.documentKinds)
  }

  register(
    'list_documents',
    {
      description:
        'List open documents with their IDs, kinds (design, board, slides), paths, and pages; ' +
        'tools for a kind, such as the slide tools for decks, are listed while one is open. ' +
        "An app chat's own document is marked chat: true; active marks the tab in front.",
      inputSchema: nameOnly
    },
    async (args, context) => {
      try {
        const res = await sendCommand(sendRPC, 'list_documents', { agent: agent(context, args) })
        kindTools.follow(res.result)
        return ok(res.result ?? {})
      } catch (e) {
        return fail(e)
      }
    }
  )

  register(
    'save_document',
    {
      description: resolvedRoot
        ? 'Save the current document to a .fig file, a .jam file for a board, or a .deck file for slides. If path is provided, it must be inside the configured MCP root.'
        : 'Save the current document to a .fig file, a .jam file for a board, or a .deck file for slides. Saves to the file the document is open from, and fails when it has none.',
      inputSchema: resolvedRoot
        ? v.strictObject({
            path: v.optional(
              v.pipe(
                v.string(),
                v.minLength(1),
                v.description(
                  'Path for the .fig file, .jam for a board, or .deck for slides, absolute or relative to the MCP root'
                )
              )
            ),
            ...automationTargetSchema
          })
        : v.strictObject({ ...automationTargetSchema })
    },
    async (args: { path?: string; document_id?: string; page_id?: string }, context) => {
      try {
        const safePath =
          args.path !== undefined && resolvedRoot
            ? await resolveSafePath(args.path, resolvedRoot)
            : undefined
        if (safePath) await consent('save_document', 'write')(safePath.realPath)
        const { target } = splitAutomationTarget(args)
        const result = await sendRPC({
          command: 'save_document',
          args: { ...target, path: safePath?.realPath, agent: agent(context, args) }
        })
        const res = result as { ok?: boolean; result?: unknown; target?: unknown; error?: string }
        if (res.ok === false) return fail(new Error(res.error))
        const response: { saved: true; path?: string; target?: unknown } = { saved: true }
        if (safePath) response.path = safePath.resolved
        if (res.target) response.target = res.target
        return ok(response)
      } catch (e) {
        return fail(e)
      }
    }
  )

  if (resolvedRoot) {
    register(
      'open_document',
      {
        inputSchema: v.strictObject({
          path: v.pipe(
            v.string(),
            v.minLength(1),
            v.description('Path to the design file, absolute or relative to the MCP root')
          ),
          ...automationTargetSchema
        })
      },
      async (args: { path: string; document_id?: string; page_id?: string }, context) => {
        try {
          const safe = await resolveSafePath(args.path, resolvedRoot)
          // The app reads the file, and saves to it later, so opening asks to write it too.
          await consent('open_document', 'write')(safe.realPath)
          const { target } = splitAutomationTarget(args)
          const result = await sendRPC({
            command: 'open_document',
            args: { ...target, path: safe.realPath, agent: agent(context, args) }
          })
          const res = result as { ok?: boolean; result?: unknown; target?: unknown; error?: string }
          if (res.ok === false) return fail(new Error(res.error))
          void kindTools.refresh()
          const response: { opened: true; target?: unknown } = { opened: true }
          if (res.target) response.target = res.target
          return ok(response)
        } catch (e) {
          return fail(e)
        }
      }
    )

    register('list_recent_documents', { inputSchema: nameOnly }, async () => {
      try {
        const res = await sendCommand(sendRPC, 'list_recent_documents', {})
        const { files } = v.parse(recentFilesResultSchema, res.result)
        const insideRoot = await Promise.all(
          files.map((file) =>
            resolveSafePath(file.path, resolvedRoot).then(
              () => true,
              () => false
            )
          )
        )
        return ok({ files: files.filter((_, index) => insideRoot[index]) })
      } catch (e) {
        return fail(e)
      }
    })

    register(
      'create_document',
      {
        inputSchema: v.strictObject({
          path: v.optional(
            v.pipe(
              v.string(),
              v.minLength(1),
              v.description(
                'Path for the new .fig file, .jam for a board, or .deck for slides, absolute or relative to the MCP root'
              )
            )
          ),
          kind: v.optional(
            v.pipe(
              v.picklist(DOCUMENT_KINDS),
              v.description(
                'A design, a board, or a slide deck; by default the kind path saves as, or else a design'
              )
            )
          ),
          ...automationTargetSchema
        })
      },
      async (
        args: { path?: string; kind?: DocumentKind; document_id?: string; page_id?: string },
        context
      ) => {
        try {
          const safePath =
            args.path !== undefined ? await resolveSafePath(args.path, resolvedRoot) : undefined
          if (safePath) await consent('create_document', 'write')(safePath.realPath)
          const { target } = splitAutomationTarget(args)
          const result = await sendRPC({
            command: 'create_document',
            args: {
              ...target,
              path: safePath?.realPath,
              kind: args.kind,
              agent: agent(context, args)
            }
          })
          const res = result as { ok?: boolean; result?: unknown; target?: unknown; error?: string }
          if (res.ok === false) return fail(new Error(res.error))
          void kindTools.refresh()
          const response: { created: true; target?: unknown } = { created: true }
          if (res.target) response.target = res.target
          return ok(response)
        } catch (e) {
          return fail(e)
        }
      }
    )
  }

  const closeEntries = {
    unsaved: v.optional(
      v.pipe(
        v.picklist(['error', 'save', 'discard']),
        v.description(
          'What to do with unsaved changes: "error" (default) fails, "save" saves first, "discard" drops them'
        )
      )
    ),
    ...automationTargetSchema
  }

  register(
    'close_document',
    {
      inputSchema: resolvedRoot
        ? v.strictObject({
            ...closeEntries,
            path: v.optional(
              v.pipe(
                v.string(),
                v.minLength(1),
                v.description(
                  'With unsaved "save": .fig path for a document never saved, inside the MCP root'
                )
              )
            )
          })
        : v.strictObject(closeEntries)
    },
    async (
      args: {
        unsaved?: 'error' | 'save' | 'discard'
        path?: string
        document_id?: string
        page_id?: string
      },
      context
    ) => {
      try {
        const safePath =
          args.path !== undefined && resolvedRoot
            ? await resolveSafePath(args.path, resolvedRoot)
            : undefined
        if (safePath) await consent('close_document', 'write')(safePath.realPath)
        const { target } = splitAutomationTarget(args)
        // An app chat's agent closes the chat's document unless it names another.
        const rpcArgs: Record<string, unknown> = { ...target, agent: agent(context, args) }
        if (args.unsaved) rpcArgs.unsaved = args.unsaved
        if (safePath) rpcArgs.path = safePath.realPath
        const res = await sendCommand(sendRPC, 'close_document', rpcArgs)
        const closed = (res.result as { closed?: boolean } | undefined)?.closed === true
        return ok(withTarget({ closed }, res))
      } catch (e) {
        return fail(e)
      }
    }
  )

  register(
    'activate_document',
    {
      inputSchema: v.strictObject({
        document_id: v.pipe(v.string(), v.description('Document/tab ID from list_documents')),
        page_id: automationTargetSchema.page_id,
        ...agentNameSchema
      })
    },
    async (args: { document_id: string; page_id?: string }, context) => {
      try {
        const { target } = splitAutomationTarget(args)
        const res = await sendCommand(sendRPC, 'activate_document', {
          ...target,
          agent: agent(context, args)
        })
        return ok(withTarget({ activated: true }, res))
      } catch (e) {
        return fail(e)
      }
    }
  )

  for (const command of ['undo', 'redo'] as const) {
    register(
      command,
      { inputSchema: v.strictObject({ ...automationTargetSchema }) },
      async (args, context) => {
        try {
          const { target } = splitAutomationTarget(args)
          const res = await sendCommand(sendRPC, command, {
            ...target,
            agent: agent(context, args)
          })
          return ok(withTarget({ ...(res.result as RPCJSONObject | undefined) }, res))
        } catch (e) {
          return fail(e)
        }
      }
    )
  }

  register('get_settings', { inputSchema: nameOnly }, async () => {
    try {
      const res = await sendCommand(sendRPC, 'get_settings', {})
      return ok(res.result ?? {})
    } catch (e) {
      return fail(e)
    }
  })

  register(
    'update_settings',
    {
      inputSchema: v.strictObject({
        settings: v.pipe(
          v.record(v.string(), v.unknown()),
          v.description(
            'Partial settings, e.g. {"appearance":{"theme":"light"},"editing":{"snapping":{"pixelGrid":false}}}. Unknown keys and invalid values are rejected.'
          )
        ),
        ...agentNameSchema
      })
    },
    async (args: { settings: Record<string, unknown> }) => {
      try {
        // Echo only the applied patch: with get_settings disabled, writing must not read.
        await sendCommand(sendRPC, 'update_settings', { settings: args.settings })
        return ok({ updated: args.settings })
      } catch (e) {
        return fail(e)
      }
    }
  )

  // They take their descriptions from the manifest.
  for (const guide of MCP_GUIDES) {
    register(guide.name, { inputSchema: nameOnly }, async () => ok({ [guide.field]: guide.text }))
  }

  if (agentSession?.defersTools) registerCallTool(mcpServer, callable, options.onToolSettled)
  // A session starts with the tools for the kinds of document the app has open.
  void kindTools.refresh()
}

/** A registered tool as `call_mcp_tool` runs it: its input, and its handler. */
interface CallableTool {
  input: v.GenericSchema
  run: (args: unknown, context: ServerContext) => Promise<CallToolResult | InputRequiredResult>
}

const callToolInputSchema = v.strictObject({
  toolName: v.pipe(v.string(), v.description('The OpenPencil tool, such as create_shape')),
  arguments: v.optional(
    v.pipe(v.record(v.string(), v.unknown()), v.description('The arguments its schema describes'))
  )
})

/**
 * Antigravity CLI holds back the tools past its schema budget and tells its model to call them
 * through `call_mcp_tool`, which it does not provide over ACP; this is that tool. It runs only the
 * tools this session registered, after checking the arguments as a direct call would.
 */
function registerCallTool(
  mcpServer: McpServer,
  callable: ReadonlyMap<string, CallableTool>,
  onToolSettled: MCPToolSettled | undefined
): void {
  mcpServer.registerTool(
    'call_mcp_tool',
    {
      description:
        'Call an OpenPencil tool by name, with the arguments its schema describes. Use it for the OpenPencil tools that are not loaded as functions.',
      inputSchema: toolInputSchema(callToolInputSchema),
      annotations: toolAnnotations('write')
    },
    async ({ toolName, arguments: args = {} }, context) => {
      try {
        const tool = callable.get(toolName)
        if (!tool) return fail(new Error(`No OpenPencil tool named "${toolName}"`))
        const parsed = v.safeParse(tool.input, args)
        if (!parsed.success) {
          return fail(
            new Error(`Invalid arguments for ${toolName}:\n${v.summarize(parsed.issues)}`)
          )
        }
        return await tool.run(parsed.output, context)
      } finally {
        await onToolSettled?.(context)
      }
    }
  )
}
