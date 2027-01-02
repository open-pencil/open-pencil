import { expect, test } from 'bun:test'

import { runTool } from '#core-tests/helpers/tools'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A Tabs component inside a Panel component, as when a component holds the component its own
 * layers use, with an instance of Panel in Screen and an instance of Screen on the page.
 */
function enclosedComponent() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const icons = ['Old icon', 'New icon'].map((name) => {
    const icon = graph.createNode('COMPONENT', page, { name, width: 20, height: 20 })
    graph.createNode('RECTANGLE', icon.id, { name: `${name} shape`, width: 20, height: 20 })
    return icon
  })
  const panel = graph.createNode('COMPONENT', page, { name: 'Panel' })
  const tabs = graph.createNode('COMPONENT', panel.id, { name: 'Tabs' })
  const label = graph.createNode('TEXT', tabs.id, { name: 'Label', text: 'Before' })
  const slot = expectDefined(graph.createInstance(icons[0].id, tabs.id, { name: 'Icon' }))
  const screen = graph.createNode('COMPONENT', page, { name: 'Screen' })
  const nested = expectDefined(graph.createInstance(panel.id, screen.id))
  const placed = expectDefined(graph.createInstance(screen.id, page))
  const shown = (id: string) =>
    graph
      .flattenTree(id)
      .filter(({ node }) => node.type === 'TEXT' || node.type === 'RECTANGLE')
      .map(({ node }) => (node.type === 'TEXT' ? node.text : node.name))
  return { graph, icons, label, slot, nested, placed, shown }
}

test('an edit in a component inside another reaches the instances of both, and undoes', async () => {
  const { graph, label, nested, placed, shown } = enclosedComponent()
  const editor = createEditor({ graph })
  editor.updateNodeWithUndo(label.id, { text: 'After' })
  await Promise.resolve()
  expect(shown(nested.id)).toEqual(['After', 'Old icon shape'])
  expect(shown(placed.id)).toEqual(['After', 'Old icon shape'])
  editor.undo.undo()
  await Promise.resolve()
  expect(shown(nested.id)).toEqual(['Before', 'Old icon shape'])
  expect(shown(placed.id)).toEqual(['Before', 'Old icon shape'])
  editor.dispose()
})

test('a document saves after an instance in a component inside another is replaced', async () => {
  const { graph, icons, slot, nested, placed, shown } = enclosedComponent()
  const editor = createEditor({ graph })
  const figma = new FigmaAPI(graph, { flushComponentSync: editor.flushComponentSync })
  await runTool(figma, 'replace_node', {
    id: slot.id,
    jsx: `<Instance name="Icon" of="${icons[1].id}" />`
  })
  await Promise.resolve()
  expect(shown(nested.id)).toEqual(['Before', 'New icon shape'])
  expect(shown(placed.id)).toEqual(['Before', 'New icon shape'])
  const reopened = await parseFigFile(await exportFigFile(graph))
  const instance = expectDefined(
    reopened.getChildren(reopened.getPages()[0].id).find((node) => node.type === 'INSTANCE')
  )
  expect(reopened.flattenTree(instance.id).map(({ node }) => node.name)).toContain('New icon shape')
  editor.dispose()
})
