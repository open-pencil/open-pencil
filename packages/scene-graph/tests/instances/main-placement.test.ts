import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  canMoveLayerInto,
  layerSafeParent,
  outermostMainComponents
} from '@open-pencil/scene-graph/instances'

/** A Card on the page, an instance of it in a section, and an Icon in a frame Holder. */
function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const body = graph.createNode('FRAME', card.id, { name: 'Body' })
  const section = graph.createNode('SECTION', page, { name: 'Section' })
  const instance = graph.createInstance(card.id, section.id)
  const bodyCopy = instance && graph.getChildren(instance.id).at(0)
  const holder = graph.createNode('FRAME', page, { name: 'Holder' })
  const icon = graph.createNode('COMPONENT', holder.id, { name: 'Icon' })
  if (!instance || !bodyCopy) throw new Error('No instance')
  return { graph, page, card, body, section, instance, bodyCopy, holder, icon }
}

describe('where main components go', () => {
  test('a component, or a frame holding one, stays out of an instance', () => {
    const { graph, body, bodyCopy, instance, holder, icon } = setup()
    for (const id of [icon.id, holder.id]) {
      expect(canMoveLayerInto(graph, id, bodyCopy.id)).toBe(false)
      expect(canMoveLayerInto(graph, id, instance.id)).toBe(false)
      expect(canMoveLayerInto(graph, id, body.id)).toBe(true)
    }
  })

  test('other layers and instances go in', () => {
    const { graph, page, bodyCopy, icon } = setup()
    const box = graph.createNode('RECTANGLE', page)
    const use = graph.createInstance(icon.id, page)
    if (!use) throw new Error('No instance')
    expect(canMoveLayerInto(graph, box.id, bodyCopy.id)).toBe(true)
    expect(canMoveLayerInto(graph, use.id, bodyCopy.id)).toBe(true)
  })

  test('a component still cannot go into itself', () => {
    const { graph, card, body, instance } = setup()
    expect(canMoveLayerInto(graph, card.id, body.id)).toBe(false)
    expect(canMoveLayerInto(graph, instance.id, body.id)).toBe(false)
  })

  test('the safe parent is the nearest one outside the instance', () => {
    const { graph, page, section, bodyCopy, icon } = setup()
    const box = graph.createNode('RECTANGLE', page)
    expect(layerSafeParent(graph, bodyCopy.id, [icon.id])).toBe(section.id)
    expect(layerSafeParent(graph, bodyCopy.id, [box.id])).toBe(bodyCopy.id)
    expect(layerSafeParent(graph, bodyCopy.id, [box.id, icon.id])).toBe(section.id)
  })

  test('finds the outermost components, and none in what an instance shows', () => {
    const { graph, page, card, holder, icon } = setup()
    graph.createNode('COMPONENT', icon.id, { name: 'Inside icon' })
    const names = (id: string) => outermostMainComponents(graph, id).map((node) => node.name)
    expect(names(holder.id)).toEqual(['Icon'])
    const use = graph.createInstance(icon.id, page)
    if (!use) throw new Error('No instance')
    const [copy] = graph.getChildren(use.id)
    expect(copy.type).toBe('COMPONENT')
    expect(names(use.id)).toEqual([])
    expect(names(copy.id)).toEqual([])
    expect(names(card.id)).toEqual(['Card'])
  })
})
