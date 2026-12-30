import { expect, test, vi } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { FileChangedOnDiskError } from '@/app/document/io/source/modified'
import { whenDocumentOpened } from '@/app/editor/preparation/opened'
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

test('a save of the document a reload replaces never writes over the version it read', async () => {
  const bytes = Uint8Array.from(await exportFigFile(new SceneGraph()))
  const file = { modified: 1, written: false }
  /** Each read of the file from `held` on waits for its own release. */
  const reads: Array<ReturnType<typeof createDeferred<undefined>>> = []
  let held = false
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Design.fig',
    getFile: async () => {
      if (held) {
        const read = createDeferred<undefined>()
        reads.push(read)
        await read.promise
      }
      return new File([bytes], 'Design.fig', { lastModified: file.modified })
    },
    createWritable: async () => new WritableStream({ close: () => void (file.written = true) })
  })
  const store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Design.fig', 'fig', handle)
  await settle()
  store.markDocumentChanged()
  file.modified = 5
  held = true
  const outgoing = store.graph
  try {
    const reloading = store.reloadDiscardingChanges()
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    const saving = store.saveFigFile().catch((error: unknown) => error)
    // The save has taken its copy and checks the file, which waits until the reload is done.
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    held = false
    reads[0].resolve(undefined)
    await reloading
    expect(store.graph === outgoing).toBe(false)
    reads[1].resolve(undefined)
    expect(await saving).toBeInstanceOf(FileChangedOnDiskError)
    expect(file.written).toBe(false)
  } finally {
    held = false
    for (const read of reads) read.resolve(undefined)
    store.dispose()
  }
})

test('a save asked for during a reload that keeps newer edits still runs and finds the changed file', async () => {
  const bytes = Uint8Array.from(await exportFigFile(new SceneGraph()))
  const file = { modified: 1, written: false }
  const read = createDeferred<undefined>()
  let held = false
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Design.fig',
    getFile: async () => {
      if (held) await read.promise
      return new File([bytes], 'Design.fig', { lastModified: file.modified })
    },
    createWritable: async () => new WritableStream({ close: () => void (file.written = true) })
  })
  const store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Design.fig', 'fig', handle)
  await settle()
  const open = store.graph
  file.modified = 5
  held = true
  try {
    store.reloadFromDisk()
    await settle()
    expect(store.state.preparation?.kind).toBe('document-reload')
    store.createShape('RECTANGLE', 0, 0, 10, 10)
    const maySave = whenDocumentOpened(store)
    read.resolve(undefined)
    expect(await maySave).toBe(true)
    expect(store.graph === open).toBe(true)
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.written).toBe(false)
  } finally {
    read.resolve(undefined)
    store.dispose()
  }
})
