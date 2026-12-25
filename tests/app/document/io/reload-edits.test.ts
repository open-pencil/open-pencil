import { expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createEditorStore } from '@/app/editor/session'

import { settle } from '#tests/helpers/async'

/** A file whose page draws a shader as it opens, which is when an edit can come. */
async function shaderFile() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const node = graph.createNode('RECTANGLE', page.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  graph.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  const bytes = await exportFigFile(graph)
  const file = { modified: 1 }
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Shader.fig',
    getFile: async () =>
      new File([Uint8Array.from(bytes)], 'Shader.fig', { lastModified: file.modified }),
    createWritable: async () => new WritableStream({ close: () => void file.modified++ })
  })
  return { file, handle }
}

async function reloadWhileDrawing(
  during: (store: ReturnType<typeof createEditorStore>) => unknown
) {
  const { file, handle } = await shaderFile()
  const store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Shader.fig', 'fig', handle)
  await settle()
  const drawing = createDeferred<undefined>()
  const drawn = createDeferred<undefined>()
  store.setShaderRasterizer({
    render: async () => {
      drawing.resolve(undefined)
      await drawn.promise
      return new Uint8Array([1])
    }
  })
  file.modified = 5
  const reloading = store.reloadDiscardingChanges()
  await drawing.promise
  await during(store)
  drawn.resolve(undefined)
  await reloading
  return { file, store }
}

test('a reloaded document counts as saved', async () => {
  const { store } = await reloadWhileDrawing(() => undefined)
  expect(store.hasUnsavedChanges()).toBe(false)
  store.dispose()
})

test('an edit made while a reloaded page draws its shaders stays unsaved', async () => {
  const { store } = await reloadWhileDrawing((open) => {
    open.renamePage(open.state.currentPageId, 'Renamed')
  })
  expect(store.graph.getPages()[0]?.name).toBe('Renamed')
  expect(store.hasUnsavedChanges()).toBe(true)
  store.dispose()
})

test('a save made while a reloaded page draws its shaders is not taken for another program’s', async () => {
  const { store } = await reloadWhileDrawing((open) => open.saveFigFile())
  store.markDocumentChanged()
  expect(await store.saveFigFile()).toBe(true)
  store.dispose()
})
