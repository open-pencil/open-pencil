import { describe, expect, test } from 'bun:test'

import { reconcileRenderedLayers } from '#design-jsx/index'

import { SceneGraph, type Effect, type NodeType, type SceneNode } from '@open-pencil/scene-graph'

interface Layer {
  type: NodeType
  name: string
  width?: number
  children?: Layer[]
}

/** Builds layers the way a render leaves them: a fresh subtree under the page. */
function build(graph: SceneGraph, layer: Layer, parentId = graph.getPages()[0].id): string {
  const node = graph.createNode(layer.type, parentId, {
    name: layer.name,
    width: layer.width ?? 10
  })
  for (const child of layer.children ?? []) build(graph, child, node.id)
  return node.id
}

function children(graph: SceneGraph, id: string): SceneNode[] {
  return graph.getChildren(id)
}

describe('reconcileRenderedLayers', () => {
  test('updates matched layers in place and keeps their ids', () => {
    const graph = new SceneGraph()
    const before = build(graph, {
      type: 'FRAME',
      name: 'Card',
      width: 200,
      children: [{ type: 'RECTANGLE', name: 'Swatch', width: 40 }]
    })
    const swatchId = children(graph, before)[0].id
    const after = build(graph, {
      type: 'FRAME',
      name: 'Card',
      width: 320,
      children: [{ type: 'RECTANGLE', name: 'Swatch', width: 80 }]
    })

    const { rootIds, ids } = reconcileRenderedLayers(graph, [before], [after])

    expect(rootIds).toEqual([before])
    expect(graph.getNode(after)).toBeUndefined()
    expect(graph.getNode(before)?.width).toBe(320)
    expect(children(graph, before).map((child) => [child.id, child.width])).toEqual([
      [swatchId, 80]
    ])
    expect(ids.get(after)).toBe(before)
  })

  test('adds, removes and reorders children to match the code', () => {
    const graph = new SceneGraph()
    const before = build(graph, {
      type: 'FRAME',
      name: 'List',
      children: [
        { type: 'RECTANGLE', name: 'A' },
        { type: 'RECTANGLE', name: 'B' },
        { type: 'RECTANGLE', name: 'C' }
      ]
    })
    const [a, , c] = children(graph, before).map((child) => child.id)
    const after = build(graph, {
      type: 'FRAME',
      name: 'List',
      children: [
        { type: 'RECTANGLE', name: 'C' },
        { type: 'ELLIPSE', name: 'New' },
        { type: 'RECTANGLE', name: 'A' }
      ]
    })

    reconcileRenderedLayers(graph, [before], [after])

    expect(children(graph, before).map((child) => child.name)).toEqual(['C', 'New', 'A'])
    const [first, , last] = children(graph, before).map((child) => child.id)
    expect([first, last]).toEqual([c, a])
  })

  test('replaces a layer whose type changed', () => {
    const graph = new SceneGraph()
    const before = build(graph, {
      type: 'FRAME',
      name: 'Card',
      children: [{ type: 'RECTANGLE', name: 'Dot' }]
    })
    const after = build(graph, {
      type: 'FRAME',
      name: 'Card',
      children: [{ type: 'ELLIPSE', name: 'Dot' }]
    })

    const { ids } = reconcileRenderedLayers(graph, [before], [after])

    const [dot] = children(graph, before)
    expect(dot.type).toBe('ELLIPSE')
    expect([...ids.values()]).toContain(dot.id)
  })

  test('keeps extra rendered roots and deletes missing ones', () => {
    const graph = new SceneGraph()
    const one = build(graph, { type: 'FRAME', name: 'One' })
    const two = build(graph, { type: 'FRAME', name: 'Two' })
    const next = build(graph, { type: 'FRAME', name: 'One again' })

    const { rootIds } = reconcileRenderedLayers(graph, [one, two], [next])

    expect(rootIds).toEqual([one])
    expect(graph.getNode(one)?.name).toBe('One again')
    expect(graph.getNode(two)).toBeUndefined()
  })

  test.each([
    { name: 'left out of its parent', dropped: 'child' },
    { name: 'replaced by another type', dropped: 'root' },
    { name: 'left out as a root', dropped: 'extra root' }
  ])('keeps aside a used component $name', ({ dropped }) => {
    const graph = new SceneGraph()
    const pebble: Layer = { type: 'COMPONENT', name: 'Pebble' }
    const shelf: Layer = { type: 'FRAME', name: 'Shelf' }
    const inShelf = dropped === 'child'
    const roots = [build(graph, inShelf ? { ...shelf, children: [pebble] } : pebble)]
    const main = inShelf ? children(graph, roots[0])[0].id : roots[0]
    if (dropped === 'extra root') {
      roots.unshift(build(graph, shelf))
    }
    const use = graph.createInstance(main, graph.addPage('Screens').id)

    reconcileRenderedLayers(graph, roots, [build(graph, shelf)])

    expect(graph.getNode(main)?.deletedFrom).toHaveLength(inShelf ? 2 : 1)
    expect(use?.componentId).toBe(main)
  })

  test.each([
    { name: 'leaves out', written: [] },
    { name: 'writes again', written: ['prop:again'] }
  ])('a variant a render drops keeps the set property the render $name', ({ written }) => {
    const graph = new SceneGraph()
    const withDots = (id: string): Partial<SceneNode> => ({
      componentPropertyDefinitions: [
        { id, name: 'Show dot', type: 'BOOLEAN', defaultValue: 'true' }
      ]
    })
    const variant = (name: string): Layer => ({ type: 'COMPONENT', name })
    const set = build(graph, {
      type: 'COMPONENT_SET',
      name: 'Latch',
      children: [variant('State=Open'), variant('State=Shut')]
    })
    graph.updateNode(set, withDots('prop:dot'))
    const [, shut] = children(graph, set)
    graph.createInstance(shut.id, graph.addPage('Screens').id)
    const next = build(graph, {
      type: 'COMPONENT_SET',
      name: 'Latch',
      children: [variant('State=Open')]
    })
    for (const id of written) {
      graph.updateNode(next, withDots(id))
    }

    reconcileRenderedLayers(graph, [set], [next])

    const properties = (id: string) =>
      graph.getNode(id)?.componentPropertyDefinitions.map((definition) => definition.id)
    expect(properties(shut.id)).toEqual(['prop:dot'])
    expect(properties(set)).toEqual(written.length > 0 ? ['prop:dot'] : [])
  })

  test.each<{ name: string; holder: NodeType; rendered: NodeType; nested: boolean }>([
    { name: 'roots', holder: 'FRAME', rendered: 'RECTANGLE', nested: false },
    { name: 'children', holder: 'BOOLEAN_OPERATION', rendered: 'BOOLEAN_OPERATION', nested: true }
  ])(
    'deletes a component whose only instance the same render drops, as $name',
    ({ holder, rendered, nested }) => {
      const graph = new SceneGraph()
      const page = graph.getPages()[0].id
      const card = nested ? build(graph, { type: 'FRAME', name: 'Card' }) : page
      const held = build(graph, { type: holder, name: 'Holder' }, card)
      const main = build(graph, { type: 'COMPONENT', name: 'Pebble' }, held)
      const use = graph.createInstance(main, card)?.id ?? ''
      const next = build(graph, {
        type: 'FRAME',
        name: 'Card',
        children: [{ type: rendered, name: 'Holder' }]
      })

      if (nested) reconcileRenderedLayers(graph, [card], [next])
      else reconcileRenderedLayers(graph, [held, use], [children(graph, next)[0].id])

      expect(graph.getNode(use)).toBeUndefined()
      expect(graph.getNode(main)).toBeUndefined()
    }
  )

  test('points rendered instances and connectors at the layers kept in place', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const render = () => {
      const card = graph.createNode('COMPONENT', page, { name: 'Card' })
      const copy = graph.createNode('INSTANCE', page, { name: 'Card copy', componentId: card.id })
      const end = (nodeId: string) => ({
        nodeId,
        magnet: 'AUTO' as const,
        position: { x: 0, y: 0 }
      })
      const link = graph.createNode('CONNECTOR', page, {
        name: 'Link',
        connectorStart: end(card.id),
        connectorEnd: end(copy.id)
      })
      return [card.id, copy.id, link.id]
    }
    const before = render()
    const after = render()

    const { rootIds } = reconcileRenderedLayers(graph, before, after)

    const [card, copy, link] = rootIds.map((id) => graph.getNode(id))
    expect(card?.id).toBe(before[0])
    expect(copy?.componentId).toBe(card?.id)
    expect([link?.connectorStart?.nodeId, link?.connectorEnd?.nodeId]).toEqual([card?.id, copy?.id])
  })
})

describe('reconcileRenderedLayers with keepChildren', () => {
  const card: Layer = {
    type: 'FRAME',
    name: 'Card',
    width: 100,
    children: [
      { type: 'TEXT', name: 'Title' },
      { type: 'FRAME', name: 'Body', children: [{ type: 'RECTANGLE', name: 'Image' }] }
    ]
  }

  test('updates a kept layer and leaves its children alone', () => {
    const graph = new SceneGraph()
    const before = build(graph, card)
    const body = children(graph, before)[1]
    const image = children(graph, body.id)[0]
    const after = build(graph, {
      type: 'FRAME',
      name: 'Card',
      width: 200,
      children: [
        { type: 'TEXT', name: 'Title' },
        { type: 'FRAME', name: 'Body', width: 50 }
      ]
    })
    const keptBody = children(graph, after)[1]

    reconcileRenderedLayers(graph, [before], [after], [keptBody.id])

    expect(graph.getNode(before)?.width).toBe(200)
    expect(graph.getNode(body.id)?.width).toBe(50)
    expect(children(graph, body.id).map((node) => node.id)).toEqual([image.id])
    expect(graph.getNode(after)).toBeUndefined()
  })

  test('keeps a kept root layer’s children', () => {
    const graph = new SceneGraph()
    const before = build(graph, card)
    const childIds = children(graph, before).map((node) => node.id)
    const after = build(graph, { type: 'FRAME', name: 'Card', width: 300 })

    reconcileRenderedLayers(graph, [before], [after], [after])

    expect(graph.getNode(before)?.width).toBe(300)
    expect(children(graph, before).map((node) => node.id)).toEqual(childIds)
  })

  test('refuses a kept layer that pairs with none, before changing anything', () => {
    const graph = new SceneGraph()
    const before = build(graph, card)
    const after = build(graph, {
      type: 'FRAME',
      name: 'Card',
      width: 200,
      children: [
        { type: 'TEXT', name: 'Title' },
        { type: 'TEXT', name: 'Body' }
      ]
    })
    const keptBody = children(graph, after)[1]

    expect(() => reconcileRenderedLayers(graph, [before], [after], [keptBody.id])).toThrow(
      'keepChildren on "Body" matches no existing layer'
    )
    expect(graph.getNode(before)?.width).toBe(100)
    expect(children(graph, before).map((node) => node.name)).toEqual(['Title', 'Body'])
  })

  test('refuses a kept layer with nothing to reconcile against', () => {
    const graph = new SceneGraph()
    const after = build(graph, { type: 'FRAME', name: 'Card' })
    expect(() => reconcileRenderedLayers(graph, [], [after], [after])).toThrow(
      'keepChildren on "Card"'
    )
  })
})

describe('effects JSX does not write', () => {
  const shadow: Effect = {
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    offset: { x: 0, y: 2 },
    radius: 4,
    spread: 0,
    visible: true
  }
  const blur: Effect = { ...shadow, type: 'LAYER_BLUR', offset: { x: 0, y: 0 } }
  // A Figma shader, which OpenPencil keeps for Figma and JSX has no helper for.
  const figmaShader: Effect = {
    ...blur,
    type: 'SHADER',
    customEffectAssetRef: { key: 'k', version: '1' }
  }

  test('stay at their places when the code changes the layer’s other effects', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const collection = graph.createCollection('Tokens')
    const radius = graph.createVariable('Blur', 'FLOAT', collection.id, 4)
    const before = graph.createNode('RECTANGLE', page, {
      name: 'Card',
      effects: [shadow, figmaShader, blur]
    })
    graph.bindVariable(before.id, 'effects/2/radius', radius.id)
    const after = graph.createNode('RECTANGLE', page, {
      name: 'Card',
      effects: [{ ...shadow, radius: 12 }, blur]
    })
    graph.bindVariable(after.id, 'effects/1/radius', radius.id)

    reconcileRenderedLayers(graph, [before.id], [after.id])

    const node = graph.getNode(before.id)
    expect(node?.effects).toEqual([{ ...shadow, radius: 12 }, figmaShader, blur])
    expect(node?.boundVariables).toEqual({ 'effects/2/radius': radius.id })
  })

  test('keep their own variables', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const collection = graph.createCollection('Tokens')
    const radius = graph.createVariable('Radius', 'FLOAT', collection.id, 4)
    const before = graph.createNode('RECTANGLE', page, {
      name: 'Card',
      effects: [shadow, figmaShader]
    })
    graph.bindVariable(before.id, 'effects/1/radius', radius.id)
    const after = graph.createNode('RECTANGLE', page, {
      name: 'Card',
      effects: [{ ...shadow, radius: 12 }]
    })

    reconcileRenderedLayers(graph, [before.id], [after.id])

    expect(graph.getNode(before.id)?.boundVariables).toEqual({ 'effects/1/radius': radius.id })
  })
})
