import { captureTouchedCheckpoint } from '@open-pencil/scene-graph/checkpoint'

import type { Editor } from '#core/editor/create'
import { layerEditRefusal } from '#core/editor/read-only'
import { resolveEditorProfile, type EditorProfileInputs } from '#core/editor/views'
import type { FigmaAPI } from '#core/figma-api'
import { runPropertyEdit } from '#core/figma-api/claims'
import { graphOf } from '#core/figma-api/graph'
import { isAtomicTool, type ToolDef } from '#core/tools/schema'

import { layoutAtomicChange, replayAtomicChange } from './atomic-layout'
import {
  countChangedLayers,
  documentChangeFromCheckpoint,
  emptyDocumentChange,
  recordChanges,
  type DocumentChange
} from './document-change'

/**
 * The most layers one atomic edit may change. Layout that follows it is not counted, and neither
 * is a write of the value a layer already had.
 */
const MAX_ATOMIC_CHANGED_LAYERS = 10_000

type MutationEditor = Pick<
  Editor,
  'graph' | 'runLayoutForNode' | 'requestRender' | 'pushUndoStep'
> & {
  state: EditorProfileInputs
}

export interface AtomicToolOptions {
  signal?: AbortSignal
  isLive?: () => boolean
  label?: string
  /**
   * Called once after preflight: the committed step's change, or an empty change for no-op,
   * source-only or rolled-back calls.
   */
  onRecorded?: (change: DocumentChange) => void
}

/**
 * Runs a tool that only changes properties of layers and variables, anywhere in the document, as
 * one undo step, and rolls it back whole when it fails. It records the layers the graph reports
 * it changing (`SceneGraph.observeNodeChanges`), so its cost follows what it touches rather than
 * the document's size. Component synchronization remains editor-owned. A call that would turn
 * layers of a slot into others fails with a `SlotClaimError`, for the caller to record as an edit
 * that may change more than properties.
 *
 * No await is permitted between snapshot and commit. Browser events, other agents and
 * cancellation cannot interleave with this bounded transaction. Async tools use their
 * existing execution path and are not exposed through WebMCP.
 */
export function executeAtomicTool(
  editor: MutationEditor,
  figma: FigmaAPI,
  def: ToolDef,
  args: Record<string, unknown>,
  options: AtomicToolOptions = {}
): unknown {
  if (!isAtomicTool(def)) throw new Error(`Not an atomic tool: ${def.name}`)
  const refused = layerEditRefusal(resolveEditorProfile(editor.state))
  if (refused) throw refused
  options.signal?.throwIfAborted()
  if (editor.graph !== graphOf(figma) || options.isLive?.() === false) {
    throw new Error('The target document is no longer open')
  }
  const graph = graphOf(figma)
  const pageId = figma.currentPageId
  const checkpoint = captureTouchedCheckpoint(graph)
  let recorded = emptyDocumentChange(pageId)

  try {
    const result = runPropertyEdit(graph, () => def.execute(figma, args))
    if (result instanceof Promise) throw new Error('Atomic tools must execute synchronously')
    if (result && typeof result === 'object' && 'error' in result) {
      throw new Error(String(result.error))
    }
    checkpoint.assertPropertiesOnly()
    const changed = countChangedLayers(graph, checkpoint)
    if (changed > MAX_ATOMIC_CHANGED_LAYERS) {
      throw new Error(
        `This edit changes ${changed} layers; one atomic agent edit may change at most ${MAX_ATOMIC_CHANGED_LAYERS}. Change fewer layers per call.`
      )
    }
    const records = recordChanges(graph, checkpoint)
    layoutAtomicChange(graph, editor, records.variables.length > 0, checkpoint.reported)
    // Layout must not restructure the document either.
    checkpoint.assertPropertiesOnly()
    checkpoint.stop()
    const change = documentChangeFromCheckpoint(graph, pageId, checkpoint, records)
    const contentChanged =
      change.variables.length > 0 || change.updated.some((update) => update.fields)
    if (!contentChanged && change.updated.length) replayAtomicChange(editor, change, 'before')
    if (contentChanged) {
      editor.pushUndoStep({
        label: `${options.label ?? 'Agent'}: ${def.name}`,
        changes: [{ kind: 'document', change, selection: 'keep', layout: 'changed' }]
      })
      recorded = change
      editor.requestRender()
    }
    return result
  } catch (error) {
    checkpoint.restore()
    editor.requestRender()
    throw error
  } finally {
    options.onRecorded?.(recorded)
  }
}
