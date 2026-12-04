/**
 * The document widget's page, which apps that render MCP Apps show under a tool's answer: Cloud's
 * read-only embed of the document the tool worked on, and a button that opens it. It speaks the
 * MCP Apps protocol (2026-01-26) to the app over `postMessage`, and asks the server's
 * `view_document` tool for the embed each time it is shown, since a view ticket lasts minutes.
 */
import * as v from 'valibot'

const PROTOCOL_VERSION = '2026-01-26'
/** The tool the widget calls for a fresh view ticket; apps keep it from the model. */
const VIEW_TOOL = 'view_document'

const messageSchema = v.looseObject({
  jsonrpc: v.literal('2.0'),
  id: v.optional(v.union([v.number(), v.string()])),
  method: v.optional(v.string()),
  params: v.optional(v.unknown()),
  result: v.optional(v.unknown()),
  error: v.optional(v.unknown())
})
const textResultSchema = v.looseObject({
  isError: v.optional(v.boolean()),
  content: v.array(v.looseObject({ type: v.string(), text: v.optional(v.string()) }))
})
const viewSchema = v.object({ name: v.string(), url: v.string(), embed_url: v.string() })
const createdSchema = v.looseObject({ document: v.looseObject({ id: v.string() }) })
const toolInputSchema = v.looseObject({
  arguments: v.optional(v.looseObject({ document_id: v.optional(v.string()) }))
})

const pending = new Map<number, { resolve(result: unknown): void; reject(error: unknown): void }>()
let nextId = 0

/** A JSON-RPC message to the app: a request, its answer, or a notification. */
function send(message: {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
}) {
  window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*')
}

function request(method: string, params: unknown): Promise<unknown> {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    send({ id, method, params })
  })
}

/** A tool result's JSON text, read with `schema`, or null for anything else. */
function jsonOf<T extends v.GenericSchema>(result: unknown, schema: T): v.InferOutput<T> | null {
  const parsed = v.safeParse(textResultSchema, result)
  if (!parsed.success || parsed.output.isError) return null
  const text = parsed.output.content.find((item) => item.type === 'text')?.text
  if (text === undefined) return null
  const value = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  return value.success ? value.output : null
}

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id)
  if (!(found instanceof type)) throw new Error(`The widget page has no #${id}`)
  return found
}

const note = element('note', HTMLDivElement)
const open = element('open', HTMLButtonElement)
const copy = element('copy', HTMLButtonElement)
const fullscreen = element('fullscreen', HTMLButtonElement)
let shownDocument: string | null = null
let link: string | null = null

async function show(documentId: string | undefined) {
  if (!documentId || documentId === shownDocument) return
  shownDocument = documentId
  const view = jsonOf(
    await request('tools/call', { name: VIEW_TOOL, arguments: { document_id: documentId } }).catch(
      () => null
    ),
    viewSchema
  )
  if (!view) {
    note.textContent = 'This document can’t be shown here.'
    return
  }
  link = view.url
  open.hidden = false
  copy.hidden = false
  element('name', HTMLSpanElement).textContent = view.name
  const frame = document.createElement('iframe')
  frame.src = view.embed_url
  frame.title = view.name
  note.replaceWith(frame)
}

open.addEventListener('click', () => {
  if (link) request('ui/open-link', { url: link }).catch(() => undefined)
})

/** How long the copy button says the link was copied. */
const COPIED_MS = 1500

async function copyLink() {
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    copy.textContent = 'Copy failed'
    return
  }
  copy.textContent = 'Copied'
  setTimeout(() => {
    copy.textContent = 'Copy link'
  }, COPIED_MS)
}

copy.addEventListener('click', () => void copyLink())

type DisplayMode = 'inline' | 'fullscreen'
const displayModeSchema = v.picklist(['inline', 'fullscreen', 'pip'])
const hostContextSchema = v.looseObject({
  displayMode: v.optional(displayModeSchema),
  availableDisplayModes: v.optional(v.array(v.string()))
})

/** Follows the mode the app shows the widget in, which full screen gives the document more of. */
function showDisplayMode(mode: string | undefined) {
  const full = mode === 'fullscreen'
  document.body.classList.toggle('fullscreen', full)
  fullscreen.textContent = full ? 'Exit full screen' : 'Full screen'
}

async function toggleFullscreen() {
  const mode: DisplayMode = document.body.classList.contains('fullscreen') ? 'inline' : 'fullscreen'
  const result = await request('ui/request-display-mode', { mode }).catch(() => null)
  if (result === null) return
  // The app answers with the mode it actually set.
  const shown = v.safeParse(v.looseObject({ mode: displayModeSchema }), result)
  showDisplayMode(shown.success ? shown.output.mode : mode)
}

fullscreen.addEventListener('click', () => void toggleFullscreen())

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return
  const parsed = v.safeParse(messageSchema, event.data)
  if (!parsed.success) return
  const message = parsed.output
  if (typeof message.id === 'number' && message.method === undefined) {
    const waiting = pending.get(message.id)
    pending.delete(message.id)
    if (message.error !== undefined) waiting?.reject(message.error)
    else waiting?.resolve(message.result)
    return
  }
  if (message.method === 'ui/notifications/tool-input') {
    const input = v.safeParse(toolInputSchema, message.params)
    if (input.success) void show(input.output.arguments?.document_id)
  } else if (message.method === 'ui/notifications/tool-result') {
    void show(jsonOf(message.params, createdSchema)?.document.id)
  } else if (message.method === 'ui/notifications/host-context-changed') {
    const context = v.safeParse(hostContextSchema, message.params)
    if (context.success && context.output.displayMode) showDisplayMode(context.output.displayMode)
  } else if (message.method === 'ui/resource-teardown' && message.id !== undefined) {
    send({ id: message.id, result: {} })
  }
})

/** The host sizes the frame from these, so they follow the page as its controls appear. */
function reportSize() {
  send({
    method: 'ui/notifications/size-changed',
    params: { width: document.body.scrollWidth, height: document.body.scrollHeight }
  })
}

// The app answers before it sends the call; an app that refuses still gets told the page is ready.
const initialized = await request('ui/initialize', {
  appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
  appInfo: { name: 'OpenPencil', version: '1' },
  protocolVersion: PROTOCOL_VERSION
}).catch(() => undefined)
// Full screen is offered only where the app can show the widget that way.
const host = v.safeParse(v.looseObject({ hostContext: v.optional(hostContextSchema) }), initialized)
const context = host.success ? host.output.hostContext : undefined
fullscreen.hidden = !context?.availableDisplayModes?.includes('fullscreen')
showDisplayMode(context?.displayMode)
send({ method: 'ui/notifications/initialized', params: {} })
new ResizeObserver(reportSize).observe(document.body)
reportSize()
