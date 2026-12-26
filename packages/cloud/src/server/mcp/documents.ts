import { documentKindSchema, type CloudTokenScope, type DocumentSummary } from '#cloud/contract'
import { scopesAllow } from '#cloud/server/tokens'
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { searchFold } from '@open-pencil/std/strings'

import { toolAnnotations } from './annotations'
import { answering, documentLink, type MCPCaller } from './context'
import { errorResult, jsonResult } from './results'
import { toolInput } from './schema'
import { DOCUMENT_WIDGET_META } from './widget'

const id = (description: string) => v.pipe(v.string(), v.uuid(), v.description(description))
const documentIdSchema = id('The document, as list_documents names it.')
const workspaceIdSchema = v.optional(
  id(
    'The workspace, as list_workspaces names it. An app connected to one workspace works there when this is left out.'
  )
)

type DocumentTool = {
  name: string
  description: string
  scope: CloudTokenScope
  /** Whether it deletes or overwrites: a reviewer counts a move to Trash, though it can be undone. */
  destructive?: boolean
  /** Whether the document it answers with is shown in the widget, where the app renders one. */
  shows?: boolean
  input: v.ObjectSchema<v.ObjectEntries, undefined>
  run: (caller: MCPCaller, args: Record<string, unknown>) => Promise<CallToolResult>
}

/** A record ID a tool's input checked, as its path takes it. */
const idOf = (value: unknown): string => v.parse(v.string(), value)

/** The workspace a call names, or the one an app's grant reaches. */
function workspaceOf(caller: MCPCaller, named: unknown): string | null {
  return typeof named === 'string' ? named : (caller.workspaceId ?? null)
}

const NO_WORKSPACE = errorResult('Name the workspace: list_workspaces lists them.')

/** What a document is, with where its person opens it. */
function withLink(caller: MCPCaller, document: DocumentSummary) {
  return { ...document, url: documentLink(caller, document.id) }
}

/** The page of history a `list_versions` call asks for, in the API's query terms. */
function versionPage(args: Record<string, unknown>): { before?: string; limit?: string } {
  const page: { before?: string; limit?: string } = {}
  if (typeof args.cursor === 'string') page.before = args.cursor
  if (typeof args.limit === 'number') page.limit = String(args.limit)
  return page
}

const DOCUMENT_TOOLS: DocumentTool[] = [
  {
    name: 'list_workspaces',
    description: 'List the OpenPencil Cloud workspaces this connection reaches.',
    scope: 'documents:read',
    input: v.object({}),
    run: async (caller) => jsonResult(await caller.api.workspaces.list())
  },
  {
    name: 'list_documents',
    description:
      'List the documents in a workspace, with the link where each opens in OpenPencil. Pass query to keep those whose name contains it.',
    scope: 'documents:read',
    input: v.object({
      workspace_id: workspaceIdSchema,
      query: v.optional(v.pipe(v.string(), v.description('Text the document name contains.')))
    }),
    async run(caller, args) {
      const workspace = workspaceOf(caller, args.workspace_id)
      if (!workspace) return NO_WORKSPACE
      const { documents } = await caller.api.documents.list({ params: { workspaceId: workspace } })
      const query = typeof args.query === 'string' ? searchFold(args.query) : ''
      return jsonResult({
        documents: documents
          .filter((document) => searchFold(document.name).includes(query))
          .map((document) => withLink(caller, document))
      })
    }
  },
  {
    name: 'create_document',
    description:
      'Create an empty document in a workspace. To design in it, the person opens its link in OpenPencil, and the design tools then work on it.',
    scope: 'documents:write',
    shows: true,
    input: v.object({
      workspace_id: workspaceIdSchema,
      name: v.pipe(v.string(), v.minLength(1), v.description('The document name.')),
      kind: v.optional(
        v.pipe(
          documentKindSchema,
          v.description('A design (the default), a board, or a slide deck.')
        )
      )
    }),
    async run(caller, args) {
      const workspace = workspaceOf(caller, args.workspace_id)
      if (!workspace) return NO_WORKSPACE
      const { document } = await caller.api.documents.create({
        params: { workspaceId: workspace },
        body: {
          name: v.parse(v.string(), args.name),
          kind: v.parse(v.optional(documentKindSchema), args.kind)
        }
      })
      return jsonResult({ document: withLink(caller, document) })
    }
  },
  {
    name: 'delete_document',
    description: 'Move a document to Trash, where restore_document brings it back.',
    scope: 'documents:write',
    destructive: true,
    input: v.object({ document_id: documentIdSchema }),
    async run(caller, args) {
      const id = idOf(args.document_id)
      await caller.api.documents.remove({ params: { documentId: id } })
      return jsonResult({ trashed: id })
    }
  },
  {
    name: 'restore_document',
    description: 'Bring a document back from Trash.',
    scope: 'documents:write',
    input: v.object({ document_id: documentIdSchema }),
    async run(caller, args) {
      const id = idOf(args.document_id)
      await caller.api.documents.restore({ params: { documentId: id } })
      return jsonResult({ restored: id })
    }
  },
  {
    name: 'list_versions',
    description:
      "List a document's version history: named versions and checkpoints, newest first. Pass the answer's nextCursor as cursor for the next, older page.",
    scope: 'documents:read',
    input: v.object({
      document_id: documentIdSchema,
      cursor: v.optional(id("The previous page's nextCursor; leave out for the newest versions.")),
      limit: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.maxValue(100),
          v.description('How many versions to list, at most 100; 50 when left out.')
        )
      )
    }),
    run: async (caller, args) =>
      jsonResult(
        await caller.api.versions.list({
          params: { documentId: idOf(args.document_id) },
          query: versionPage(args)
        })
      )
  },
  {
    name: 'save_version',
    description:
      'Name the document as last saved to Cloud in its version history, so it can be restored later. Edits an open editor has not uploaded yet are not in it.',
    scope: 'documents:write',
    // The document API trims and checks the name and description as Save to version history does.
    input: v.object({
      document_id: documentIdSchema,
      name: v.pipe(v.string(), v.minLength(1), v.description('The version name.')),
      description: v.optional(v.pipe(v.string(), v.description('What changed in this version.')))
    }),
    run: async (caller, args) =>
      jsonResult(
        await caller.api.versions.save({
          params: { documentId: idOf(args.document_id) },
          body: {
            name: v.parse(v.string(), args.name),
            description: v.parse(v.optional(v.string()), args.description)
          }
        })
      )
  }
]

/** Registers the tools that manage documents and their history, as far as the token's scopes go. */
export function registerDocumentTools(server: McpServer, caller: MCPCaller) {
  for (const tool of DOCUMENT_TOOLS) {
    if (!scopesAllow(caller.scopes, tool.scope)) continue
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: toolInput(tool.input),
        annotations: toolAnnotations(tool.scope === 'documents:read', tool.destructive ?? false),
        ...(caller.viewTicket && tool.shows ? { _meta: DOCUMENT_WIDGET_META } : {})
      },
      (args) => answering(() => tool.run(caller, args))
    )
  }
}
