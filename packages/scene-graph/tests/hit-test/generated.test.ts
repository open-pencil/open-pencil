import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { SOLID_FILL } from '@open-pencil/test-support/scene'

/** A code component whose render holds a menu below its own box, over a layer of the page. */
function openMenu() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const under = graph.createNode('RECTANGLE', page, {
    fills: [SOLID_FILL],
    width: 400,
    height: 400
  })
  const select = graph.createNode('COMPONENT_RENDER', page, { width: 100, height: 30 })
  const root = graph.createNode('FRAME', select.id, { width: 100, height: 30 })
  const menu = graph.createNode('FRAME', root.id, {
    fills: [SOLID_FILL],
    y: 40,
    width: 100,
    height: 80
  })
  return { graph, page, under, select, root, menu }
}

test('a click on what a code component draws past its box selects the component', () => {
  const { graph, page, under, select } = openMenu()

  expect(graph.hitTestSelectable(50, 80, page, new Set())?.id).toBe(select.id)
  expect(graph.hitTestDeep(50, 80, page)?.id).toBe(select.id)
  expect(graph.hitTest(50, 80, page)?.id).toBe(select.id)
  // Between its box and the menu it draws nothing.
  expect(graph.hitTestSelectable(50, 35, page, new Set())?.id).toBe(under.id)
})

test('what a code component clips away or hides is not hit', () => {
  const { graph, page, under, root, menu } = openMenu()

  graph.updateNode(root.id, { clipsContent: true })
  expect(graph.hitTestSelectable(50, 80, page, new Set())?.id).toBe(under.id)

  graph.updateNode(root.id, { clipsContent: false })
  graph.updateNode(menu.id, { visible: false })
  expect(graph.hitTestSelectable(50, 80, page, new Set())?.id).toBe(under.id)
})
