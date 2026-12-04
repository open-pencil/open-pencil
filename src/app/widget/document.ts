import { App } from '@modelcontextprotocol/ext-apps'
import * as v from 'valibot'
import { computed, onScopeDispose, shallowRef } from 'vue'

import {
  CLOUD_MCP_VIEW_TOOL,
  cloudCreatedDocumentSchema,
  cloudDocumentViewSchema,
  type CloudDocumentView
} from '@open-pencil/cloud/contract'

const textResultSchema = v.looseObject({
  isError: v.optional(v.boolean()),
  content: v.array(v.looseObject({ type: v.string(), text: v.optional(v.string()) }))
})
const toolInputSchema = v.looseObject({ document_id: v.optional(v.string()) })

/** What the app tells the widget about where it shows it: its theme and display modes. */
type HostContext = NonNullable<ReturnType<App['getHostContext']>>

/** A tool result's JSON text, read with `schema`, or null for an error or anything else. */
function toolJSON<T extends v.GenericSchema>(result: unknown, schema: T): v.InferOutput<T> | null {
  const parsed = v.safeParse(textResultSchema, result)
  if (!parsed.success || parsed.output.isError) return null
  const text = parsed.output.content.find((item) => item.type === 'text')?.text
  if (text === undefined) return null
  const value = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  return value.success ? value.output : null
}

/**
 * The widget's side of MCP Apps: it hears which document the tool under it works on, from the
 * tool's arguments or the document it made, and asks the server's `view_document` tool for that
 * document's embed each time it is shown, since a view ticket lasts minutes. It follows the mode
 * the app shows it in, and asks the app to open links and change modes, since a sandboxed frame
 * can do neither itself.
 */
export function useDocumentWidget() {
  const app = new App(
    { name: 'OpenPencil', version: '1' },
    { availableDisplayModes: ['inline', 'fullscreen'] }
  )
  const context = shallowRef<HostContext>()
  const view = shallowRef<CloudDocumentView | null>(null)
  const unavailable = shallowRef(false)
  /** The app did not open the document's link, which its link can still be copied for. */
  const linkFailed = shallowRef(false)
  /** The document shown, or being asked for; a request that fails clears it, so the next tries again. */
  let wanted: string | null = null

  async function show(documentId: string | undefined) {
    if (!documentId || documentId === wanted) return
    wanted = documentId
    const result = await app
      .callServerTool({ name: CLOUD_MCP_VIEW_TOOL, arguments: { document_id: documentId } })
      .catch(() => null)
    // A later request, for another document, answers for itself.
    if (wanted !== documentId) return
    view.value = toolJSON(result, cloudDocumentViewSchema)
    unavailable.value = view.value === null
    if (!view.value) wanted = null
  }

  app.ontoolinput = ({ arguments: input }) => {
    const parsed = v.safeParse(toolInputSchema, input)
    if (parsed.success) void show(parsed.output.document_id)
  }
  app.ontoolresult = (result) =>
    void show(toolJSON(result, cloudCreatedDocumentSchema)?.document.id)
  app.onhostcontextchanged = (changed) => {
    context.value = { ...context.value, ...changed }
  }
  async function connect() {
    try {
      await app.connect()
      context.value = app.getHostContext()
    } catch {
      // An app that does not answer shows nothing to ask for, so the widget says so.
      unavailable.value = true
    }
  }
  void connect()
  onScopeDispose(() => void app.close())

  /** Full screen is offered only where the app can show the widget that way. */
  const canFullscreen = computed(
    () => context.value?.availableDisplayModes?.includes('fullscreen') ?? false
  )
  const fullscreen = computed(() => context.value?.displayMode === 'fullscreen')

  async function toggleFullscreen() {
    const requested = fullscreen.value ? 'inline' : 'fullscreen'
    // The app answers with the mode it actually set; one that fails keeps the mode it has.
    const answer = await app.requestDisplayMode({ mode: requested }).catch(() => null)
    if (answer) context.value = { ...context.value, displayMode: answer.mode }
  }

  async function openInEditor() {
    if (!view.value) return
    // An app may refuse a link, as its policy allows, or not answer at all.
    const answer = await app.openLink({ url: view.value.url }).catch(() => null)
    linkFailed.value = !answer || answer.isError === true
  }

  return {
    view,
    unavailable,
    linkFailed,
    theme: computed(() => context.value?.theme),
    canFullscreen,
    fullscreen,
    toggleFullscreen,
    openInEditor
  }
}
