import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A Trailing component holding an instance of `nested`, given its own `layer` overrides there,
 * and an instance of Trailing whose copy of it a file records as showing `swappedTo`: a claim
 * names the component, and Figma writes nothing more for what the replaced layer keeps.
 */
function swappedByFile(
  graph: SceneGraph,
  nested: SceneNode,
  swappedTo: SceneNode,
  layer: Partial<SceneNode>
) {
  const pageId = graph.getPages()[0].id
  const trailing = graph.createNode('COMPONENT', pageId, {
    name: 'Trailing',
    width: 49,
    height: 28
  })
  const template = expectDefined(graph.createInstance(nested.id, trailing.id), 'template')
  for (const field of Object.keys(layer)) setLayerOverride(graph, template, field)
  graph.updateNode(template.id, layer)
  graph.syncInstance(template.id)
  const outer = expectDefined(graph.createInstance(trailing.id, pageId, { y: 200 }), 'outer')
  const copyOfTemplate = expectDefined(graph.getChildren(outer.id)[0], 'copy')
  setLayerOverride(graph, copyOfTemplate, 'componentId', swappedTo.id)
  graph.syncInstance(outer.id)
  const copy = expectDefined(graph.getChildren(outer.id)[0], 'swapped copy')
  expect(copy.componentId).toBe(swappedTo.id)
  return copy
}

describe('a nested copy a file records as swapped', () => {
  test('keeps the size the layer it replaced was given, with its layers scaled to it', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const icon = (name: string, box: Partial<SceneNode>) => {
      const component = graph.createNode('COMPONENT', pageId, { name, width: 24, height: 24 })
      graph.createNode('VECTOR', component.id, {
        name: 'icon',
        ...box,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      return component
    }
    const arrow = icon('arrow_right', { x: 10, y: 7, width: 5, height: 10 })
    const handle = icon('drag_handle', { x: 4, y: 9, width: 16, height: 6 })
    const copy = swappedByFile(graph, arrow, handle, { width: 20, height: 20 })

    // An edit to the component it shows syncs the copy straight from it.
    graph.syncInstances(handle.id)

    expect([copy.width, copy.height]).toEqual([20, 20])
    const vector = expectDefined(graph.getChildren(copy.id)[0], 'vector')
    const round = (value: number) => Math.round(value * 100) / 100
    expect([vector.x, vector.y, vector.width, vector.height].map(round)).toEqual([
      3.33, 7.5, 13.33, 5
    ])
  })

  test('keeps the fills the layer it replaced was given', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const button = (name: string) =>
      graph.createNode('COMPONENT', pageId, {
        name,
        width: 32,
        height: 40,
        fills: [colorToFill({ r: 0.95, g: 0.93, b: 0.97, a: 1 })]
      })
    const expand = button('Type=Expand')
    const collapse = button('Type=Collapse')
    const copy = swappedByFile(graph, expand, collapse, { fills: [] })

    graph.syncInstances(collapse.id)

    expect(copy.fills).toEqual([])
  })
})
