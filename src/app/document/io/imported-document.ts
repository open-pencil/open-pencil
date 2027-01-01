import { createEditor, type Editor } from '@open-pencil/core'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { loadFont } from '@/app/editor/fonts'
import type { EditorPreparationHandle as DocumentLoadSession } from '@/app/editor/preparation/types'

type ApplyImportedOptions = {
  prepare?: boolean
  /** Runs right before the document goes in; throwing keeps the one that is open. */
  beforeReplace?: () => void
  /** Runs as soon as the document is in, before anyone can edit it. */
  afterReplace?: () => void
}

export async function applyImportedDocument(
  editor: Editor,
  imported: SceneGraph,
  load?: DocumentLoadSession,
  { prepare = true, beforeReplace, afterReplace }: ApplyImportedOptions = {}
) {
  const firstPage = imported.getPages()[0] as SceneNode | undefined
  const pageId = firstPage?.id ?? imported.rootId
  try {
    if (prepare) {
      const stagingEditor = createEditor({
        graph: imported,
        loadFont,
        skipInitialGraphSetup: true
      })
      try {
        load?.update({ phase: 'populating-page', detail: firstPage?.name ?? null })
        const prepared = await stagingEditor.preparePage(pageId, {
          signal: load?.signal,
          onProgress: (progress) => load?.update(progress)
        })
        load?.signal.throwIfAborted()
        if (!prepared) throw new Error('Imported page preparation was superseded')
      } finally {
        stagingEditor.dispose()
      }
    } else {
      load?.signal.throwIfAborted()
    }
    beforeReplace?.()
  } catch (error) {
    editor.releaseGraphResources(imported)
    throw error
  }

  // The outgoing document's reader worker and archive copies go with it once it is replaced: the
  // tab never returns to that graph, and a large document does not fit in a page twice.
  const outgoing = editor.graph
  try {
    editor.replaceGraph(imported)
  } finally {
    if (editor.graph !== outgoing) editor.releaseGraphResources(outgoing)
  }
  editor.undo.clear()
  editor.clearSelection()
  afterReplace?.()
  // The staging editor draws no shader frames: it has no rasterizer, nor a renderer to draw a
  // Shader effect's layer with. This editor has both, and draws those the page has not saved
  // before the loader gives way to it. The document is in by now, so a cancelled load stops the
  // drawing without failing the open; the frames it left are drawn on the next edit or visit. A
  // newer open that has put its own document in owns the tab, so this one fails as cancelled.
  if (prepare)
    await editor
      .drawPageShaderFrames(pageId, {
        signal: load?.signal,
        onProgress: (progress) => load?.update(progress)
      })
      .catch((error: unknown) => {
        if (!load?.signal.aborted || editor.graph !== imported) throw error
      })
}
