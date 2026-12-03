import { cloudEmbedViewURL } from '#cloud/contract'
import type { McpServer } from '@modelcontextprotocol/server'
import dedent from 'dedent'
import * as v from 'valibot'

import { toolAnnotations } from './annotations'
import { answering, documentLink, type MCPCaller } from './context'
import { errorResult, jsonResult } from './results'
import { toolInput } from './schema'

/**
 * The widget apps that render MCP Apps show under a tool that works on a Cloud document. Apps keep
 * a widget by its address, so a changed page takes the next version's.
 */
export const DOCUMENT_WIDGET_URI = 'ui://openpencil/document/2'
const WIDGET_MIME_TYPE = 'text/html;profile=mcp-app'
/** The tool the widget calls for a fresh view ticket; apps keep it from the model. */
const VIEW_TOOL = 'view_document'

/** What a tool names to have its document shown in the widget under its call. */
export const DOCUMENT_WIDGET_META = { ui: { resourceUri: DOCUMENT_WIDGET_URI } }

/**
 * The widget: Cloud's read-only embed of the document the tool worked on, live as it changes, and
 * a button that opens it in OpenPencil. It learns the document from the call's arguments or, for
 * a new one, its result, and asks `view_document` for the embed each time it is shown, since a
 * view ticket lasts minutes and a chat is read again later.
 */
const WIDGET_HTML = dedent`
  <!doctype html>
  <html>
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root { color-scheme: light dark; font: 13px/1.4 system-ui, sans-serif; }
    body { margin: 0; }
    .frame { position: relative; height: 420px; border-radius: 8px; overflow: hidden; background: #1e1e1e; }
    iframe { width: 100%; height: 100%; border: 0; display: block; }
    .bar { display: flex; align-items: center; gap: 8px; padding: 8px 2px 0; }
    .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .8; }
    button { font: inherit; padding: 5px 12px; border-radius: 6px; border: 0; background: #0d99ff; color: #fff; cursor: pointer; }
    .note { position: absolute; inset: 0; display: grid; place-items: center; color: #aaa; padding: 16px; text-align: center; }
  </style>
  </head>
  <body>
  <div class="frame"><div class="note" id="note">Opening the document…</div></div>
  <div class="bar"><span class="name" id="name"></span><button id="open" hidden>Open in OpenPencil</button></div>
  <script>
  let next = 0
  const pending = new Map()
  const send = (message) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*')
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++next
    pending.set(id, { resolve, reject })
    send({ id, method, params })
  })
  const note = document.getElementById('note')
  const open = document.getElementById('open')
  let documentId = null
  let link = null

  function textOf(result) {
    const text = result && result.content && result.content.find((item) => item.type === 'text')
    try { return text ? JSON.parse(text.text) : null } catch { return null }
  }
  async function show(id) {
    if (!id || id === documentId) return
    documentId = id
    try {
      const result = await request('tools/call', { name: '${VIEW_TOOL}', arguments: { document_id: id } })
      const view = textOf(result)
      if (result.isError || !view || !view.embed_url) throw new Error('no view')
      link = view.url
      open.hidden = false
      document.getElementById('name').textContent = view.name || ''
      const frame = document.createElement('iframe')
      frame.src = view.embed_url
      frame.title = view.name || 'OpenPencil document'
      note.replaceWith(frame)
    } catch {
      note.textContent = 'This document can’t be shown here.'
    }
  }
  open.addEventListener('click', () => { if (link) request('ui/open-link', { url: link }).catch(() => {}) })

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return
    const message = event.data
    if (!message || message.jsonrpc !== '2.0') return
    if (message.id !== undefined && !message.method) {
      const waiting = pending.get(message.id)
      pending.delete(message.id)
      if (waiting) message.error ? waiting.reject(message.error) : waiting.resolve(message.result)
      return
    }
    if (message.method === 'ui/notifications/tool-input') {
      show(message.params && message.params.arguments && message.params.arguments.document_id)
    } else if (message.method === 'ui/notifications/tool-result') {
      const result = textOf(message.params)
      show(result && result.document && result.document.id)
    } else if (message.method === 'ui/resource-teardown') {
      send({ id: message.id, result: {} })
    }
  })

  const initialized = () => {
    send({ method: 'ui/notifications/initialized', params: {} })
    // The host sizes the frame from these, so they follow the page as its controls appear.
    const resized = () => send({ method: 'ui/notifications/size-changed', params: { width: document.body.scrollWidth, height: document.body.scrollHeight } })
    new ResizeObserver(resized).observe(document.body)
    resized()
  }
  request('ui/initialize', {
    appCapabilities: { availableDisplayModes: ['inline'] },
    appInfo: { name: 'OpenPencil', version: '1' },
    protocolVersion: '2026-01-26'
  }).then(initialized, initialized)
  </script>
  </body>
  </html>
`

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
        if (!document) return errorResult('Not found.')
        return jsonResult({
          name: document.name,
          url: documentLink(caller, documentId),
          embed_url: cloudEmbedViewURL(caller.publicURL, documentId, await viewTicket(documentId))
        })
      })
  )
}
