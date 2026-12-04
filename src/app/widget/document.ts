import { App } from '@modelcontextprotocol/ext-apps'
import * as v from 'valibot'
import { computed, onScopeDispose, shallowRef } from 'vue'

/**
 * The tool the widget calls for a fresh view ticket (`packages/cloud/src/server/mcp/widget.ts`);
 * apps keep it from the model.
 */
const VIEW_TOOL = 'view_document'

const textResultSchema = v.looseObject({
  isError: v.optional(v.boolean()),
  content: v.array(v.looseObject({ type: v.string(), text: v.optional(v.string()) }))
})
const viewSchema = v.object({ name: v.string(), url: v.string(), embed_url: v.string() })
/** What a tool that made a document answers, such as `create_document`. */
const createdSchema = v.looseObject({ document: v.looseObject({ id: v.string() }) })
const toolInputSchema = v.looseObject({ document_id: v.optional(v.string()) })

/** What the app tells the widget about where it shows it: its theme and display modes. */
type HostContext = NonNullable<ReturnType<App['getHostContext']>>

/** The document the widget shows: its name, its link, and the read-only embed of it. */
export type DocumentView = v.InferOutput<typeof viewSchema>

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
  const view = shallowRef<DocumentView | null>(null)
  const unavailable = shallowRef(false)
  let shown: string | null = null

  async function show(documentId: string | undefined) {
    if (!documentId || documentId === shown) return
    shown = documentId
    const result = await app
      .callServerTool({ name: VIEW_TOOL, arguments: { document_id: documentId } })
      .catch(() => null)
    view.value = toolJSON(result, viewSchema)
    unavailable.value = view.value === null
  }

  app.ontoolinput = ({ arguments: input }) => {
    const parsed = v.safeParse(toolInputSchema, input)
    if (parsed.success) void show(parsed.output.document_id)
  }
  app.ontoolresult = (result) => void show(toolJSON(result, createdSchema)?.document.id)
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
    // The app answers with the mode it actually set.
    const { mode } = await app.requestDisplayMode({ mode: requested })
    context.value = { ...context.value, displayMode: mode }
  }

  function openInEditor() {
    if (view.value) void app.openLink({ url: view.value.url })
  }

  return {
    view,
    unavailable,
    theme: computed(() => context.value?.theme),
    canFullscreen,
    fullscreen,
    toggleFullscreen,
    openInEditor
  }
}
