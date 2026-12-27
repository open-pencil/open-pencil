import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { createEditor } from '#core/editor'

beforeAll(initCodec)

function layersUnder(graph: SceneGraph, id: string): SceneNode[] {
  return graph.getChildren(id).flatMap((node) => [node, ...layersUnder(graph, node.id)])
}

/** A `Panel` instance on the first page, its slot filled with a `Row` instance inside a frame. */
async function openedPanel() {
  const source = new SceneGraph()
  const figma = new FigmaAPI(source)
  const row = figma.createComponent()
  row.name = 'Row'
  row.appendChild(figma.createEllipse())
  const variants = ['State=Collapsed', 'State=Expanded'].map((name) => {
    const variant = figma.createComponent()
    variant.name = name
    variant.createSlot()
    return variant
  })
  const set = figma.combineAsVariants(variants, figma.currentPage)
  set.name = 'Panel set'
  const panel = variants[0].createInstance()
  panel.name = 'Panel'
  figma.currentPage.appendChild(panel)
  const slot = panel.children.find((child) => child.type === 'SLOT')
  if (!slot || slot.type !== 'SLOT') throw new Error('Missing Panel slot')
  const group = figma.createFrame()
  group.name = 'Group'
  group.appendChild(row.createInstance())
  slot.appendChild(group)
  const input = await exportFigFile(source)
  return parseFigFile(input.slice().buffer, { populate: 'first-page' })
}

function panelOf(graph: SceneGraph): SceneNode {
  const panel = layersUnder(graph, graph.getPages()[0].id).find((node) => node.name === 'Panel')
  if (!panel) throw new Error('Missing Panel')
  return panel
}

/** The variant the panel shows and the layers inside it. */
function shown(graph: SceneGraph) {
  const panel = panelOf(graph)
  return {
    variant: graph.getNode(panel.componentId ?? '')?.name,
    layers: layersUnder(graph, panel.id).map((node) => `${node.type} ${node.name}`)
  }
}

/** Two saves in a row reopen as the open document shows. */
async function expectSaved(graph: SceneGraph) {
  for (let save = 0; save < 2; save++) {
    const bytes = await exportFigFile(graph)
    const reopened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
    expect(shown(reopened)).toEqual(shown(graph))
  }
}

function switchVariant(graph: SceneGraph): void {
  const panel = panelOf(graph)
  const current = graph.getNode(panel.componentId ?? '')
  const other = graph.getChildren(current?.parentId ?? '').find((node) => node.id !== current?.id)
  if (!other) throw new Error('Missing other variant')
  graph.swapInstanceComponent(panel.id, other.id)
}

function groupId(graph: SceneGraph): string {
  const group = layersUnder(graph, panelOf(graph).id).find((node) => node.name === 'Group')
  if (!group) throw new Error('Missing Group')
  return group.id
}

describe('saving an opened file whose slot content was replaced', () => {
  test('after switching the variant of the instance around it', async () => {
    const graph = await openedPanel()
    switchVariant(graph)
    expect(shown(graph).variant).toBe('State=Expanded')
    expect(shown(graph).layers).toContain('FRAME Group')
    await expectSaved(graph)
  })

  test('after deleting a layer in the slot, which stays deleted', async () => {
    const graph = await openedPanel()
    graph.deleteNode(groupId(graph))
    expect(shown(graph).layers).not.toContain('FRAME Group')
    await expectSaved(graph)
  })

  test('after deleting a layer in the slot, undoing, and redoing', async () => {
    const graph = await openedPanel()
    const before = shown(graph)
    const editor = createEditor({ graph })
    editor.select([groupId(graph)])
    editor.deleteSelected()
    const deleted = shown(graph)
    expect(deleted.layers).not.toContain('FRAME Group')
    await expectSaved(graph)
    editor.undoAction()
    expect(shown(graph)).toEqual(before)
    await expectSaved(graph)
    editor.redoAction()
    expect(shown(graph)).toEqual(deleted)
    await expectSaved(graph)
  })
})
