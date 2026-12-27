import { expect, spyOn, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'

import { applyImportedDocument } from '@/app/document/io/imported-document'
import { createEditorPreparationController } from '@/app/editor/preparation/controller'
import { createInitialAppEditorState } from '@/app/editor/session/types'

test('cancelled imported-document staging preserves the live graph', async () => {
  const liveGraph = new SceneGraph()
  const liveEditor = createEditor({ graph: liveGraph, skipInitialGraphSetup: true })
  const imported = new SceneGraph()
  const importedPage = imported.getPages()[0]
  if (!importedPage) throw new Error('Expected imported page')
  imported.updateNode(importedPage.id, { name: 'Imported' })
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveGraph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  preparation.cancel()
  const release = spyOn(liveEditor, 'releaseGraphResources')

  try {
    await expect(applyImportedDocument(liveEditor, imported, preparation)).rejects.toHaveProperty(
      'name',
      'AbortError'
    )
    expect(liveEditor.graph).toBe(liveGraph)
    expect(release).toHaveBeenCalledTimes(1)
    expect(release.mock.calls[0]?.[0] === imported).toBe(true)
  } finally {
    release.mockRestore()
    liveEditor.dispose()
  }
})

test('a staging failure before replacement releases the discarded import', async () => {
  const liveGraph = new SceneGraph()
  const liveEditor = createEditor({ graph: liveGraph, skipInitialGraphSetup: true })
  const imported = new SceneGraph()
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveGraph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  const release = spyOn(liveEditor, 'releaseGraphResources')
  const progress = spyOn(preparation, 'update').mockImplementation(() => {
    throw new Error('Staging failed')
  })

  try {
    await expect(applyImportedDocument(liveEditor, imported, preparation)).rejects.toThrow(
      'Staging failed'
    )
    expect(liveEditor.graph).toBe(liveGraph)
    expect(release).toHaveBeenCalledTimes(1)
    expect(release.mock.calls[0]?.[0] === imported).toBe(true)
  } finally {
    progress.mockRestore()
    release.mockRestore()
    liveEditor.dispose()
  }
})

test('prepared imported documents replace the live graph only after staging', async () => {
  const liveGraph = new SceneGraph()
  const liveEditor = createEditor({ graph: liveGraph, skipInitialGraphSetup: true })
  const imported = new SceneGraph()
  const page = imported.getPages()[0]
  if (!page) throw new Error('Expected imported page')
  imported.updateNode(page.id, { name: 'Imported' })

  await applyImportedDocument(liveEditor, imported)

  expect(liveEditor.graph).toBe(imported)
  expect(liveEditor.state.currentPageId).toBe(page.id)
  liveEditor.dispose()
})

test('a prepared document that can no longer replace the live graph is released', async () => {
  const liveGraph = new SceneGraph()
  const liveEditor = createEditor({ graph: liveGraph, skipInitialGraphSetup: true })
  const imported = new SceneGraph()
  const release = spyOn(liveEditor, 'releaseGraphResources')
  try {
    await expect(
      applyImportedDocument(liveEditor, imported, undefined, {
        beforeReplace() {
          throw new Error('Superseded')
        }
      })
    ).rejects.toThrow('Superseded')
    expect(liveEditor.graph).toBe(liveGraph)
    expect(release).toHaveBeenCalledWith(imported)
  } finally {
    release.mockRestore()
    liveEditor.dispose()
  }
})

test('deferred imported documents replace the graph without staging the first page', async () => {
  const liveGraph = new SceneGraph()
  const liveEditor = createEditor({ graph: liveGraph, skipInitialGraphSetup: true })
  const imported = new SceneGraph()
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveGraph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  const progress = spyOn(preparation, 'update')

  await applyImportedDocument(liveEditor, imported, preparation, { prepare: false })

  expect(liveEditor.graph).toBe(imported)
  // Staging reports populating the first page; the page the tab shows prepares itself later.
  expect(progress).not.toHaveBeenCalled()
  liveEditor.dispose()
})

test('an opened document shows its first page with the shader frames it never saved', async () => {
  const imported = new SceneGraph()
  const page = imported.getPages()[0]
  if (!page) throw new Error('Expected imported page')
  const node = imported.createNode('RECTANGLE', page.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  imported.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  const liveEditor = createEditor({
    graph: new SceneGraph(),
    skipInitialGraphSetup: true,
    shaderRasterizer: { render: () => Promise.resolve(new Uint8Array([1])) }
  })
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveEditor.graph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  const progress = spyOn(preparation, 'update')

  try {
    await applyImportedDocument(liveEditor, imported, preparation)

    expect(imported.images.get(shader.image)).toEqual(new Uint8Array([1]))
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ phase: 'drawing-shaders' }))
  } finally {
    liveEditor.dispose()
  }
})

test('cancelling an open while its shader frames are drawn keeps the document it put in', async () => {
  const imported = new SceneGraph()
  const page = imported.getPages()[0]
  if (!page) throw new Error('Expected imported page')
  const node = imported.createNode('RECTANGLE', page.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  imported.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  const liveEditor = createEditor({ graph: new SceneGraph(), skipInitialGraphSetup: true })
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveEditor.graph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  liveEditor.setShaderRasterizer({
    render: () => {
      preparation.cancel()
      return Promise.resolve(new Uint8Array([1]))
    }
  })

  try {
    await applyImportedDocument(liveEditor, imported, preparation)

    expect(liveEditor.graph).toBe(imported)
  } finally {
    liveEditor.dispose()
  }
})

test('an open whose document a newer open replaced while its shader frames are drawn fails as cancelled', async () => {
  const imported = new SceneGraph()
  const page = imported.getPages()[0]
  if (!page) throw new Error('Expected imported page')
  const node = imported.createNode('RECTANGLE', page.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  imported.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  const newer = new SceneGraph()
  const liveEditor = createEditor({ graph: new SceneGraph(), skipInitialGraphSetup: true })
  const controller = createEditorPreparationController(
    createInitialAppEditorState(liveEditor.graph.rootId)
  )
  const preparation = controller.begin({ kind: 'document-open' })
  liveEditor.setShaderRasterizer({
    render: () => {
      preparation.cancel()
      liveEditor.replaceGraph(newer)
      return Promise.resolve(new Uint8Array([1]))
    }
  })

  try {
    await expect(applyImportedDocument(liveEditor, imported, preparation)).rejects.toBeDefined()
    expect(liveEditor.graph).toBe(newer)
  } finally {
    liveEditor.dispose()
  }
})
