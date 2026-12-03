import { shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createShaderRasterizer } from '#vue/canvas/surface'

/**
 * An editor that only shows a document: read-only, so its visitor can pan, zoom, select, and
 * switch pages, as an embed or a page of documentation shows a design.
 */
export function createViewerEditor(): Editor {
  const graph = new SceneGraph()
  const editor = createEditor({
    graph,
    state: shallowReactive(createDefaultEditorState(graph.getPages()[0].id)),
    shaderRasterizer: createShaderRasterizer()
  })
  editor.setReadOnly(true)
  return editor
}
