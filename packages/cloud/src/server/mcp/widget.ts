import { cloudEmbedViewURL } from '#cloud/contract'
import type { McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { toolAnnotations } from './annotations'
import { answering, documentLink, type MCPCaller } from './context'
import widget from './document-widget.json'
import { jsonResult } from './results'
import { toolInput } from './schema'

/**
 * The widget apps that render MCP Apps show under a tool that works on a Cloud document. Apps keep
 * a widget by its address, so a changed page takes the next version's.
 */
export const DOCUMENT_WIDGET_URI = 'ui://openpencil/document/3'
const WIDGET_MIME_TYPE = 'text/html;profile=mcp-app'
/** The tool the widget calls for a fresh view ticket (`src/app/widget/document.ts`); apps keep it from the model. */
const VIEW_TOOL = 'view_document'

/** What a tool names to have its document shown in the widget under its call. */
export const DOCUMENT_WIDGET_META = { ui: { resourceUri: DOCUMENT_WIDGET_URI } }

/**
 * The widget: Cloud's read-only embed of the document the tool worked on, live as it changes, and
 * the ways out of the chat. Its page is the app's `pages/widget.html`, which the build makes one document.
 */
const WIDGET_HTML = v.parse(v.object({ html: v.string() }), widget).html

/**
 * Registers the document widget and the tool it calls, for an app whose grant can be narrowed
 * to one document: the widget frames only this server's embed, with a ticket that shows that
 * document read-only and nothing else.
 */
export function registerDocumentWidget(
  server: McpServer,
  caller: MCPCaller,
  viewTicket: (documentId: string) => Promise<string>
) {
  server.registerResource(
    'OpenPencil document',
    DOCUMENT_WIDGET_URI,
    {
      mimeType: WIDGET_MIME_TYPE,
      description: 'The document a tool worked on, live, with a button that opens it.'
    },
    () => ({
      contents: [
        {
          uri: DOCUMENT_WIDGET_URI,
          mimeType: WIDGET_MIME_TYPE,
          text: WIDGET_HTML,
          _meta: {
            ui: {
              csp: { frameDomains: [new URL(caller.publicURL).origin] },
              // Copy link writes the document's link to the clipboard.
              permissions: { clipboardWrite: {} },
              prefersBorder: false
            }
          }
        }
      ]
    })
  )
  server.registerTool(
    VIEW_TOOL,
    {
      description: "Show a document in the tool's widget, read-only. Called by the widget itself.",
      inputSchema: toolInput(v.object({ document_id: v.pipe(v.string(), v.uuid()) })),
      annotations: toolAnnotations(true, false),
      _meta: { ui: { resourceUri: DOCUMENT_WIDGET_URI, visibility: ['app'] } }
    },
    async ({ document_id: documentId }) =>
      answering(async () => {
        // The app's own token must reach the document before it gets a ticket for it.
        const { document } = await caller.api.documents.summary({ params: { documentId } })
        return jsonResult({
          name: document.name,
          url: documentLink(caller, documentId),
          embed_url: cloudEmbedViewURL(caller.publicURL, documentId, await viewTicket(documentId))
        })
      })
  )
}
