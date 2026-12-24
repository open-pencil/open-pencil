import { afterEach, expect, test } from 'bun:test'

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

const layersNamed = (graph: SceneGraph, name: string): SceneNode[] =>
  graph
    .getPages(true)
    .flatMap((page) => graph.flattenTree(page.id))
    .map(({ node }) => node)
    .filter((node) => node.name === name)

const layerNamed = (graph: SceneGraph, name: string) =>
  expectDefined(layersNamed(graph, name).at(0), name)

const childNamed = (graph: SceneGraph, parentId: string, name: string) =>
  expectDefined(
    graph.getChildren(parentId).find((node) => node.name === name),
    name
  )

/** `Panel` holds the component `Badge`, whose connector `Link` joins its `Note` and `Plate`. */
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

function expectJoinedInside(graph: SceneGraph, holderId: string) {
  const link = childNamed(graph, holderId, 'Link')
  const note = childNamed(graph, holderId, 'Note')
  expect(connectorEndIds(graph, link)).toEqual([note.id, childNamed(graph, holderId, 'Plate').id])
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
      const components = layersNamed(graph, 'Badge').filter(({ type }) => type === 'COMPONENT')
      const mains = components.filter(({ id }) => !id.startsWith('I'))
      expect(mains).toHaveLength(badges)
      const use = layerNamed(graph, 'Badge use')
      for (const holder of [...mains, use]) {
        expectJoinedInside(graph, holder.id)
      }
      const main = expectDefined(graph.getNode(use.componentId ?? ''), 'component of Badge use')
      const definition = childNamed(graph, main.id, 'Link')
      expect(childNamed(graph, use.id, 'Link').connectorStart).toEqual(definition.connectorStart)
      expect(childNamed(graph, use.id, 'Link').connectorEnd).toEqual(definition.connectorEnd)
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
  const definition = childNamed(graph, layerNamed(graph, 'Badge').id, 'Link')
  await editor.pasteSnapshot(await copyNamed(editor, ['Panel', 'Badge use']))
  const pastedUse = expectDefined(
    [...editor.state.selectedIds]
      .map((id) => graph.getNode(id))
      .find((node) => node?.name === 'Badge use'),
    'pasted Badge use'
  )
  const link = childNamed(graph, pastedUse.id, 'Link')
  expect(link.connectorStart).toEqual(definition.connectorStart)
  expect(link.connectorEnd).toEqual(definition.connectorEnd)
  expectJoinedInside(graph, pastedUse.id)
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
      childNamed(target.graph, badge.id, 'Plate').id,
      layerNamed(target.graph, 'Dot').id
    ])
  }
)
