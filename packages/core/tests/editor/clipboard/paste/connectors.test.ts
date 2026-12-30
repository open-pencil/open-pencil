import { afterEach, expect, test } from 'bun:test'

import { layerNamed } from '#core-tests/helpers/fig/patch'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorEndIds,
  createConnector
} from '@open-pencil/scene-graph/connectors'
import { createSticky, stickySublayers } from '@open-pencil/scene-graph/generated'
import { expectDefined } from '@open-pencil/test-support/assert'
import { childNamed } from '@open-pencil/test-support/fig/traversal'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function openEditor(): Editor {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

const childOf = (graph: SceneGraph, parent: SceneNode, name: string) =>
  expectDefined(childNamed(graph, parent, name), name)

async function badgeInPanel(): Promise<Editor> {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const panel = graph.createNode('COMPONENT', page, { name: 'Panel', width: 700, height: 400 })
  const badge = graph.createNode('COMPONENT', panel.id, { name: 'Badge', width: 600, height: 300 })
  const note = createSticky(graph, badge.id, { text: 'Hello' })
  const plate = graph.createNode('RECTANGLE', badge.id, {
    name: 'Plate',
    x: 400,
    width: 100,
    height: 100
  })
  const link = createConnector(graph, badge.id, {
    start: boundEndpoint(note.id),
    end: boundEndpoint(plate.id)
  })
  graph.updateNode(note.id, { name: 'Note' })
  graph.updateNode(link.id, { name: 'Link' })
  graph.createInstance(badge.id, page, { name: 'Badge use', y: 500 })
  graph.createInstance(panel.id, page, { name: 'Panel use', y: 900 })
  await Promise.resolve()
  return editor
}

async function copyNamed(editor: Editor, names: readonly string[]) {
  editor.select(names.map((name) => layerNamed(editor.graph, name).id))
  return expectDefined((await editor.prepareCopy()).snapshot, 'clipboard snapshot')
}

function expectJoinedInside(graph: SceneGraph, holder: SceneNode) {
  const link = childOf(graph, holder, 'Link')
  const note = childOf(graph, holder, 'Note')
  expect(connectorEndIds(graph, link)).toEqual([note.id, childOf(graph, holder, 'Plate').id])
  expect(stickySublayers(graph, note)?.body.text).toBe('Hello')
}

test.each([
  { names: ['Badge use'], badges: 1 },
  { names: ['Panel', 'Badge use'], badges: 1 },
  { names: ['Badge use', 'Panel use'], badges: 1 },
  { names: ['Badge', 'Badge use', 'Panel use'], badges: 2 },
  { names: ['Panel use', 'Badge use', 'Badge'], badges: 2 }
])(
  '$names pasted in a new document join each Link to its own layers',
  async ({ names, badges }) => {
    const snapshot = await copyNamed(await badgeInPanel(), names)
    const target = openEditor()
    await target.pasteSnapshot(snapshot)

    const expectJoined = (graph: SceneGraph) => {
      const components = [...graph.getAllNodes()].filter(
        (node) => node.name === 'Badge' && node.type === 'COMPONENT'
      )
      const mains = components.filter(({ id }) => !id.startsWith('I'))
      expect(mains).toHaveLength(badges)
      const use = layerNamed(graph, 'Badge use')
      for (const holder of [...mains, use]) {
        expectJoinedInside(graph, holder)
      }
      const main = expectDefined(graph.getNode(use.componentId ?? ''), 'component of Badge use')
      const definition = childOf(graph, main, 'Link')
      expect(childOf(graph, use, 'Link').connectorStart).toEqual(definition.connectorStart)
      expect(childOf(graph, use, 'Link').connectorEnd).toEqual(definition.connectorEnd)
    }
    expectJoined(target.graph)
    await Promise.resolve()
    expectJoined(target.graph)
    expectJoined(await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(target.graph))))
  }
)

test('an instance pasted beside its live component keeps the ends of that component', async () => {
  const editor = await badgeInPanel()
  const { graph } = editor
  const definition = childOf(graph, layerNamed(graph, 'Badge'), 'Link')
  await editor.pasteSnapshot(await copyNamed(editor, ['Panel', 'Badge use']))
  const pastedUse = expectDefined(
    [...editor.state.selectedIds]
      .map((id) => graph.getNode(id))
      .find((node) => node?.name === 'Badge use'),
    'pasted Badge use'
  )
  const link = childOf(graph, pastedUse, 'Link')
  expect(link.connectorStart).toEqual(definition.connectorStart)
  expect(link.connectorEnd).toEqual(definition.connectorEnd)
  expectJoinedInside(graph, pastedUse)
})

test.each([
  ['Outside', 'Badge', 'Panel use'],
  ['Panel use', 'Badge', 'Outside']
])(
  'a connector copied with a component joins that copy of it: %s, %s, %s',
  async (first, second, third) => {
    const editor = await badgeInPanel()
    const { graph } = editor
    const page = editor.state.currentPageId
    const dot = graph.createNode('RECTANGLE', page, { name: 'Dot', x: 900, width: 50, height: 50 })
    const outside = createConnector(graph, page, {
      start: boundEndpoint(layerNamed(graph, 'Plate').id),
      end: boundEndpoint(dot.id)
    })
    graph.updateNode(outside.id, { name: 'Outside' })
    const snapshot = await copyNamed(editor, [first, second, third, 'Dot'])
    const target = openEditor()
    await target.pasteSnapshot(snapshot)

    const pasted = target.graph.getChildren(target.state.currentPageId)
    const badge = expectDefined(
      pasted.find((node) => node.name === 'Badge'),
      'pasted Badge'
    )
    expect(badge.type).toBe('COMPONENT')
    expect(connectorEndIds(target.graph, layerNamed(target.graph, 'Outside'))).toEqual([
      childOf(target.graph, badge, 'Plate').id,
      layerNamed(target.graph, 'Dot').id
    ])
  }
)

test('a component restored by a paste joins a layer that has since left it in its own copy', async () => {
  const editor = await badgeInPanel()
  const { graph } = editor
  const panel = layerNamed(graph, 'Panel')
  const snapshot = await copyNamed(editor, ['Panel', 'Badge use'])
  graph.reparentNode(layerNamed(graph, 'Plate').id, panel.id)
  editor.select([layerNamed(graph, 'Badge use').id, childOf(graph, panel, 'Badge').id])
  editor.deleteSelected()
  await Promise.resolve()

  await editor.pasteSnapshot(snapshot)

  const restored = expectDefined(
    graph
      .getChildren(editor.state.currentPageId)
      .find((node) => node.name === 'Badge' && node.type === 'COMPONENT'),
    'restored Badge'
  )
  expectJoinedInside(graph, restored)
})

test('an instance pasted beside its live component keeps the end it has outside it', async () => {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge', width: 300, height: 200 })
  const plate = graph.createNode('RECTANGLE', badge.id, { name: 'Plate' })
  const dot = graph.createNode('RECTANGLE', page, { name: 'Dot', x: 900 })
  const link = createConnector(graph, badge.id, {
    start: boundEndpoint(plate.id),
    end: boundEndpoint(dot.id)
  })
  graph.updateNode(link.id, { name: 'Link' })
  graph.createInstance(badge.id, page, { name: 'Badge use', y: 500 })
  await Promise.resolve()

  await editor.pasteSnapshot(await copyNamed(editor, ['Badge', 'Badge use', 'Dot']))
  await Promise.resolve()

  const pastedUse = expectDefined(
    [...editor.state.selectedIds]
      .map((id) => graph.getNode(id))
      .find((node) => node?.name === 'Badge use'),
    'pasted Badge use'
  )
  expect(connectorEndIds(graph, childOf(graph, pastedUse, 'Link'))).toEqual([
    childOf(graph, pastedUse, 'Plate').id,
    dot.id
  ])
})
