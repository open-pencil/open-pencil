import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  createLibraryRevision,
  materializeLibraryAsset,
  updateLibraryDefinitions
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { namesUnder } from '@open-pencil/test-support/fig/traversal'

import { createEditor } from '#core/editor'
import { populateFigInternalPages } from '#core/kiwi/fig/session/document-state'

beforeAll(initCodec)

function named(graph: SceneGraph, name: string): SceneNode {
  const found = [...graph.getAllNodes()].find((node) => node.name === name)
  if (!found) throw new Error(`Missing ${name}`)
  return found
}

const revisionOf = (graph: SceneGraph) =>
  createLibraryRevision({ libraryId: 'design-system', name: 'Design system', graph })

/** A library whose `Dialog` holds a `Row` with instances of two of `Button`'s three variants. */
function library(): SceneGraph {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const variants = ['A', 'B', 'C'].map((kind) => {
    const variant = figma.createComponent()
    variant.name = `Kind=${kind}`
    return variant
  })
  const button = figma.combineAsVariants(variants, figma.currentPage)
  button.name = 'Button'
  const dialog = figma.createComponent()
  dialog.name = 'Dialog'
  const row = figma.createFrame()
  row.name = 'Row'
  dialog.appendChild(row)
  for (const [index, variant] of variants.slice(0, 2).entries()) {
    const use = variant.createInstance()
    use.name = `Use ${index}`
    row.appendChild(use)
  }
  for (const [index, { id }] of [button, ...variants, dialog].entries())
    graph.updateNode(id, { componentKey: `key${index}` })
  return graph
}

/** A saved document with an instance of `Dialog`, opened with only its first page read. */
async function openedDocument(source: SceneGraph): Promise<SceneGraph> {
  const graph = new SceneGraph()
  const key = named(source, 'Dialog').componentKey ?? ''
  const { componentId } = materializeLibraryAsset(graph, await revisionOf(source), key)
  graph.createInstance(componentId, graph.getPages()[0].id, { name: 'Placed' })
  const bytes = await exportFigFile(graph)
  return parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
}

async function savedNames(graph: SceneGraph) {
  const bytes = await exportFigFile(graph)
  const reopened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
  populateFigInternalPages(reopened)
  return {
    dialog: namesUnder(reopened, named(reopened, 'Dialog').id),
    button: namesUnder(reopened, named(reopened, 'Button').id)
  }
}

describe('updating a library in a file whose definitions page is not read yet', () => {
  test('saves after the update drops a frame of nested instances, and after undo and redo', async () => {
    const source = library()
    const graph = await openedDocument(source)
    source.deleteNode(named(source, 'Row').id)
    const revision = await revisionOf(source)
    const editor = createEditor({ graph })
    try {
      editor.recordEdit({ label: 'Update library', selection: 'keep' }, () => {
        updateLibraryDefinitions(graph, revision)
      })
      const button = ['Kind=A', 'Kind=B', 'Kind=C']
      const updated = { dialog: [], button }
      expect(await savedNames(graph)).toEqual(updated)
      expect(await savedNames(graph)).toEqual(updated)
      editor.undoAction()
      expect(await savedNames(graph)).toEqual({ dialog: ['Row', 'Use 0', 'Use 1'], button })
      editor.redoAction()
      expect(await savedNames(graph)).toEqual(updated)
    } finally {
      editor.dispose()
    }
  })

  test('redraws a definition only a variant not read yet uses, without copying it in again', async () => {
    const source = library()
    const icon = source.createNode('COMPONENT', source.getPages()[0].id, {
      name: 'Icon',
      componentKey: 'icon'
    })
    source.createInstance(icon.id, named(source, 'Kind=C').id, { name: 'Icon use' })
    const graph = await openedDocument(source)
    source.updateNode(icon.id, { cornerRadius: 12 })
    const { updated } = updateLibraryDefinitions(graph, await revisionOf(source))
    expect(updated).toContain('icon')
    const icons = [...graph.getAllNodes()].filter((node) => node.name === 'Icon')
    expect(icons.map((node) => node.cornerRadius)).toEqual([12])
    expect(named(graph, 'Icon use').componentId).toBe(icons[0].id)
    await exportFigFile(graph)
  })

  test('saves after the update drops a variant nothing uses any more', async () => {
    const source = library()
    const graph = await openedDocument(source)
    graph.deleteNode(named(graph, 'Placed').id)
    source.deleteNode(named(source, 'Use 1').id)
    source.deleteNode(named(source, 'Kind=B').id)
    updateLibraryDefinitions(graph, await revisionOf(source))
    expect(await savedNames(graph)).toEqual({
      dialog: ['Row', 'Use 0'],
      button: ['Kind=A', 'Kind=C']
    })
  })
})
