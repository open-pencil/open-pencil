import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'
import { firstPageId } from '@open-pencil/test-support/scene'

import { rect } from './helpers'

describe('SceneGraph', () => {
  test('create rectangle', () => {
    const graph = new SceneGraph()
    const id = rect(graph, 'Rect', 100, 100, 200, 150)
    const node = getNodeOrThrow(graph, id)
    expect(node).toBeDefined()
    expect(expectDefined(node, 'node').type).toBe('RECTANGLE')
    expect(node.x).toBe(100)
    expect(node.width).toBe(200)
  })

  test('create node skips imported ids that collide with the local generator', () => {
    let nextId = 1
    const graph = new SceneGraph(() => `0:${nextId++}`)
    const page = firstPageId(graph)
    const nextLocalId = `0:${nextId}`
    const imported = graph.createNode('RECTANGLE', page, {
      id: nextLocalId,
      name: 'Imported node'
    })
    const countBefore = graph.nodes.size

    const created = graph.createNode('RECTANGLE', page, { name: 'Fresh node' })

    expect(created.id).not.toBe(imported.id)
    expect(graph.nodes.size).toBe(countBefore + 1)
    expect(graph.getNode(imported.id)?.name).toBe('Imported node')
    expect(graph.getNode(created.id)?.name).toBe('Fresh node')
  })

  test('refuses an id in use, leaving the node that has it where it is', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page, { name: 'Frame' })
    const node = rect(graph, 'Kept')
    const create = () => graph.createNodeWithId(node, 'RECTANGLE', frame.id, { name: 'Second' })

    expect(create).toThrow(`Node id ${node} is in use`)
    expect(graph.getNode(node)).toMatchObject({ name: 'Kept', parentId: page })
    expect(graph.getChildren(frame.id)).toEqual([])

    graph.deleteNode(node)
    expect(create()).toMatchObject({ id: node, parentId: frame.id })
  })

  test('create and delete', () => {
    const graph = new SceneGraph()
    const id = rect(graph, 'R')
    expect(graph.getNode(id)).toBeTruthy()
    graph.deleteNode(id)
    expect(graph.getNode(id)).toBeFalsy()
  })

  test('delete frame recursively deletes children', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page, {
      name: 'F',
      x: 0,
      y: 0,
      width: 200,
      height: 200
    }).id
    const child1 = graph.createNode('RECTANGLE', frame, {
      name: 'C1',
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }).id
    const child2 = graph.createNode('RECTANGLE', frame, {
      name: 'C2',
      x: 20,
      y: 20,
      width: 10,
      height: 10
    }).id

    expect(graph.getNode(frame)).toBeTruthy()
    expect(graph.getNode(child1)).toBeTruthy()
    expect(graph.getNode(child2)).toBeTruthy()

    graph.deleteNode(frame)

    // Frame and all children should be deleted
    expect(graph.getNode(frame)).toBeFalsy()
    expect(graph.getNode(child1)).toBeFalsy()
    expect(graph.getNode(child2)).toBeFalsy()
    // Page should have no children
    expect(graph.getChildren(page)).toHaveLength(0)
  })

  test('delete nested frame deletes all descendants', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const outer = graph.createNode('FRAME', page, {
      name: 'Outer',
      x: 0,
      y: 0,
      width: 300,
      height: 300
    }).id
    const inner = graph.createNode('FRAME', outer, {
      name: 'Inner',
      x: 10,
      y: 10,
      width: 100,
      height: 100
    }).id
    const leaf = graph.createNode('RECTANGLE', inner, {
      name: 'Leaf',
      x: 5,
      y: 5,
      width: 20,
      height: 20
    }).id
    // Another top-level node to verify it survives
    const survivor = rect(graph, 'Survivor')

    graph.deleteNode(outer)

    expect(graph.getNode(outer)).toBeFalsy()
    expect(graph.getNode(inner)).toBeFalsy()
    expect(graph.getNode(leaf)).toBeFalsy()
    expect(graph.getNode(survivor)).toBeTruthy()
    expect(graph.getChildren(page)).toHaveLength(1)
  })

  test('delete instance cleans up instance index', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const comp = graph.createNode('COMPONENT', page, { name: 'Comp', width: 100, height: 40 })
    graph.createNode('RECTANGLE', comp.id, { name: 'BG', width: 100, height: 40 })
    const inst = expectDefined(graph.createInstance(comp.id, page), 'instance')
    expect(inst).toBeDefined()
    expect(graph.getInstances(comp.id)).toHaveLength(1)

    graph.deleteNode(inst.id)
    expect(graph.getInstances(comp.id)).toHaveLength(0)
  })

  test('delete root is no-op', () => {
    const graph = new SceneGraph()
    const rootId = graph.rootId
    const before = graph.nodes.size
    graph.deleteNode(rootId)
    expect(graph.nodes.size).toBe(before)
  })

  test('reparent into frame', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      name: 'F',
      x: 50,
      y: 50,
      width: 400,
      height: 400
    }).id
    const r = rect(graph, 'R', 100, 100)
    graph.reparentNode(r, frame)
    const children = graph.getChildren(frame)
    expect(children.map((c) => c.id)).toContain(r)
  })

  test('reparent to same parent is no-op', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const r = rect(graph, 'R', 100, 200)
    const node = getNodeOrThrow(graph, r)
    expect(node).toBeDefined()
    expect(expectDefined(node, 'node').parentId).toBe(page)
    graph.reparentNode(r, page)
    // Position should not change
    const after = getNodeOrThrow(graph, r)
    expect(after).toBeDefined()
    expect(expectDefined(after, 'updated node').x).toBe(100)
    expect(expectDefined(after, 'updated node').y).toBe(200)
    expect(after.parentId).toBe(page)
    expect(graph.getChildren(page)).toHaveLength(1)
  })

  test('reparent preserves absolute position', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      name: 'F',
      x: 200,
      y: 100,
      width: 400,
      height: 400
    }).id
    const r = rect(graph, 'R', 300, 150)
    // Node is at (300, 150) absolute on page
    const absBefore = graph.getAbsolutePosition(r)
    expect(absBefore.x).toBe(300)
    expect(absBefore.y).toBe(150)

    graph.reparentNode(r, frame)
    // Now node is inside frame at (200,100), so local coords should be (100, 50)
    const after = getNodeOrThrow(graph, r)
    expect(after).toBeDefined()
    expect(expectDefined(after, 'updated node').x).toBe(100)
    expect(after.y).toBe(50)
    // Absolute position preserved
    const absAfter = graph.getAbsolutePosition(r)
    expect(absAfter.x).toBe(300)
    expect(absAfter.y).toBe(150)
  })

  test('reparent removes from old parent childIds', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame1 = graph.createNode('FRAME', page, {
      name: 'F1',
      x: 0,
      y: 0,
      width: 200,
      height: 200
    }).id
    const frame2 = graph.createNode('FRAME', page, {
      name: 'F2',
      x: 300,
      y: 0,
      width: 200,
      height: 200
    }).id
    const r = rect(graph, 'R', 10, 10)
    // Move R into F1 first
    graph.reparentNode(r, frame1)
    expect(graph.getChildren(frame1).map((c) => c.id)).toContain(r)
    // Now reparent to F2
    graph.reparentNode(r, frame2)
    expect(graph.getChildren(frame1).map((c) => c.id)).not.toContain(r)
    expect(graph.getChildren(frame2).map((c) => c.id)).toContain(r)
  })

  test('reparent deep hierarchy preserves child positions', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page, {
      name: 'F',
      x: 50,
      y: 50,
      width: 200,
      height: 200
    }).id
    const inner = graph.createNode('FRAME', page, {
      name: 'Inner',
      x: 100,
      y: 100,
      width: 80,
      height: 80
    }).id
    const child = graph.createNode('RECTANGLE', inner, {
      name: 'Child',
      x: 10,
      y: 10,
      width: 20,
      height: 20
    }).id

    // Child is at (110, 110) absolute
    expect(graph.getAbsolutePosition(child)).toEqual({ x: 110, y: 110 })

    // Reparent inner frame into frame F
    graph.reparentNode(inner, frame)

    // Inner was at (100,100), frame is at (50,50), so inner's local = (50,50)
    const innerNode = getNodeOrThrow(graph, inner)
    expect(innerNode).toBeDefined()
    expect(expectDefined(innerNode, 'inner node').x).toBe(50)
    expect(innerNode.y).toBe(50)
    // Child still at (10,10) relative to inner, absolute = (110,110)
    expect(graph.getAbsolutePosition(child)).toEqual({ x: 110, y: 110 })
  })

  test('ancestor walks stop on a parent cycle', () => {
    const graph = new SceneGraph()
    const first = graph.createNode('FRAME', firstPageId(graph))
    const second = graph.createNode('FRAME', first.id)
    graph.updateNode(first.id, { parentId: second.id })

    expect(graph.isDescendant(second.id, firstPageId(graph))).toBe(false)
    expect(graph.closest(second.id, (node) => node.type === 'CANVAS')).toBeUndefined()
    expect(graph.closest(second.id, (node) => node.id === first.id)).toBe(first)
  })

  test('pageOf finds the page a node is on', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page, { name: 'Frame' })
    const nested = graph.createNode('RECTANGLE', frame.id, { name: 'Nested' })
    expect(graph.pageOf(nested.id)).toBe(page)
    expect(graph.pageOf(page)).toBe(page)
    expect(graph.pageOf(graph.rootId)).toBeNull()
    expect(graph.pageOf('missing')).toBeNull()
  })

  test('children order', () => {
    const graph = new SceneGraph()
    rect(graph, 'A')
    rect(graph, 'B')
    rect(graph, 'C')
    const names = graph.getChildren(firstPageId(graph)).map((n) => n.name)
    expect(names).toEqual(['A', 'B', 'C'])
  })

  test('pages', () => {
    const graph = new SceneGraph()
    expect(graph.getPages()).toHaveLength(1)
    expect(graph.getPages()[0].name).toBe('Page 1')
    const page2 = graph.addPage('Page 2')
    expect(graph.getPages()).toHaveLength(2)
    expect(page2.name).toBe('Page 2')
    rect(graph, 'Shape', 0, 0, 50, 50)
    expect(graph.getChildren(firstPageId(graph))).toHaveLength(1)
    expect(graph.getChildren(page2.id)).toHaveLength(0)
  })

  test('countDescendants returns 0 for empty page', () => {
    const graph = new SceneGraph()
    expect(graph.countDescendants(firstPageId(graph))).toBe(0)
  })

  test('countDescendants counts direct children', () => {
    const graph = new SceneGraph()
    rect(graph, 'A')
    rect(graph, 'B')
    rect(graph, 'C')
    expect(graph.countDescendants(firstPageId(graph))).toBe(3)
  })

  test('countDescendants counts nested descendants recursively', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      name: 'F',
      x: 0,
      y: 0,
      width: 200,
      height: 200
    })
    rect(graph, 'Top', 0, 0) // direct child of page
    graph.createNode('RECTANGLE', frame.id, { name: 'Inner1', x: 0, y: 0, width: 10, height: 10 })
    graph.createNode('RECTANGLE', frame.id, { name: 'Inner2', x: 0, y: 0, width: 10, height: 10 })
    // Page has 2 direct children (frame + Top) + frame has 2 children = 4 total
    expect(graph.countDescendants(firstPageId(graph))).toBe(4)
  })

  test('countDescendants is per-page (multi-page document)', () => {
    const graph = new SceneGraph()
    const page1 = firstPageId(graph)
    const page2 = graph.addPage('Page 2').id

    // Add 3 nodes to page 1
    rect(graph, 'A')
    rect(graph, 'B')
    rect(graph, 'C')

    // Add 1 node to page 2
    graph.createNode('RECTANGLE', page2, { name: 'D', x: 0, y: 0, width: 10, height: 10 })

    expect(graph.countDescendants(page1)).toBe(3)
    expect(graph.countDescendants(page2)).toBe(1)
    // Total nodes across all pages is 4 + 2 pages + 1 root = 7
    expect(graph.nodes.size).toBe(7)
  })

  test('update node', () => {
    const graph = new SceneGraph()
    const id = rect(graph, 'R')
    graph.updateNode(id, { x: 200, name: 'Updated' })
    const node = getNodeOrThrow(graph, id)
    expect(node).toBeDefined()
    expect(expectDefined(node, 'node').x).toBe(200)
    expect(node.name).toBe('Updated')
  })

  test('create instance names its copies after itself and the layers they copy', () => {
    const graph = new SceneGraph()
    const comp = graph.createNode('COMPONENT', firstPageId(graph), {
      name: 'Btn',
      width: 100,
      height: 40
    })
    const child = graph.createNode('RECTANGLE', comp.id, { name: 'BG', width: 100, height: 40 })
    const instance = expectDefined(graph.createInstance(comp.id, firstPageId(graph)), 'instance')
    expect(instance).toBeDefined()
    expect(expectDefined(instance, 'instance').type).toBe('INSTANCE')
    expect(instance.componentId).toBe(comp.id)
    const instChildren = graph.getChildren(instance.id)
    expect(instChildren).toHaveLength(1)
    expect(instChildren[0].id).toBe(instanceLayerId(instance.id, [child.id]))
    expect(instChildren[0].componentId).toBeNull()
    expect(instChildren[0].name).toBe('BG')
  })

  test('syncInstances propagates changes from component to instance', () => {
    const graph = new SceneGraph()
    const comp = graph.createNode('COMPONENT', firstPageId(graph), {
      name: 'Card',
      width: 200,
      height: 100
    })
    const label = graph.createNode('TEXT', comp.id, { name: 'Title', text: 'Hello', fontSize: 14 })
    const instance = expectDefined(graph.createInstance(comp.id, firstPageId(graph)), 'instance')
    expect(instance).toBeDefined()
    const instLabel = graph.getChildren(expectDefined(instance, 'instance').id)[0]
    expect(instLabel.text).toBe('Hello')

    graph.updateNode(label.id, { text: 'Updated', fontSize: 18 })
    graph.syncInstances(comp.id)

    expect(instLabel.text).toBe('Updated')
    expect(instLabel.fontSize).toBe(18)
  })

  test('syncInstances preserves overrides', () => {
    const graph = new SceneGraph()
    const comp = graph.createNode('COMPONENT', firstPageId(graph), {
      name: 'Card',
      width: 200,
      height: 100
    })
    graph.createNode('TEXT', comp.id, { name: 'Title', text: 'Default', fontSize: 14 })
    const instance = expectDefined(graph.createInstance(comp.id, firstPageId(graph)), 'instance')
    expect(instance).toBeDefined()
    const instLabel = graph.getChildren(expectDefined(instance, 'instance').id)[0]

    // Override the text on the instance child
    graph.updateNode(instLabel.id, { text: 'Custom' })
    graph.updateNode(instance.id, {
      instanceOverrides: {
        self: new Map(),
        layers: new Map([[comp.childIds[0], new Map([['text', 'Custom']])]])
      }
    })

    // Change component
    graph.updateNode(graph.getChildren(comp.id)[0].id, { text: 'New Default', fontSize: 20 })
    graph.syncInstances(comp.id)

    // Text preserved (overridden), fontSize synced (not overridden)
    expect(instLabel.text).toBe('Custom')
    expect(instLabel.fontSize).toBe(20)
  })

  test('syncInstances adds new children from component', () => {
    const graph = new SceneGraph()
    const comp = graph.createNode('COMPONENT', firstPageId(graph), {
      name: 'Card',
      width: 200,
      height: 100
    })
    graph.createNode('RECTANGLE', comp.id, { name: 'BG' })
    const instance = expectDefined(graph.createInstance(comp.id, firstPageId(graph)), 'instance')
    expect(instance).toBeDefined()
    expect(graph.getChildren(expectDefined(instance, 'instance').id)).toHaveLength(1)

    graph.createNode('TEXT', comp.id, { name: 'Label', text: 'New' })
    graph.syncInstances(comp.id)

    const instChildren = graph.getChildren(expectDefined(instance, 'instance').id)
    expect(instChildren).toHaveLength(2)
    expect(instChildren[1].name).toBe('Label')
    expect(instChildren[1].text).toBe('New')
  })

  test('detachInstance breaks link', () => {
    const graph = new SceneGraph()
    const comp = graph.createNode('COMPONENT', firstPageId(graph), {
      name: 'Btn',
      width: 100,
      height: 40
    })
    graph.createNode('RECTANGLE', comp.id, { name: 'BG' })
    const instance = expectDefined(graph.createInstance(comp.id, firstPageId(graph)), 'instance')
    expect(instance).toBeDefined()
    expect(expectDefined(instance, 'instance').type).toBe('INSTANCE')

    graph.detachInstance(expectDefined(instance, 'instance').id)
    expect(expectDefined(instance, 'instance').type).toBe('FRAME')
    expect(instance.componentId).toBeNull()
    expect(graph.getInstances(comp.id)).toHaveLength(0)
  })
})

describe('flattenTree', () => {
  test('keeps depth-first sibling order and the supplied depth', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const first = graph.createNode('FRAME', page)
    const nested = graph.createNode('FRAME', first.id)
    const leaf = graph.createNode('RECTANGLE', nested.id)
    const sibling = graph.createNode('RECTANGLE', page)

    expect(graph.flattenTree(page, 3)).toEqual([
      { node: first, depth: 3 },
      { node: nested, depth: 4 },
      { node: leaf, depth: 5 },
      { node: sibling, depth: 3 }
    ])
    expect(graph.flattenTree()).toEqual([
      { node: getNodeOrThrow(graph, page), depth: 0 },
      { node: first, depth: 1 },
      { node: nested, depth: 2 },
      { node: leaf, depth: 3 },
      { node: sibling, depth: 1 }
    ])
    expect(graph.flattenTree('missing')).toEqual([])
    expect(graph.flattenTree(leaf.id)).toEqual([])
  })

  test('flattens a wide subtree without spreading its descendants into a call', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page)
    const leaf = graph.createNode('RECTANGLE', frame.id)
    // Repeated entries isolate traversal from node creation and layout costs.
    frame.childIds = Array.from({ length: 1_000_000 }, () => leaf.id)
    const sibling = graph.createNode('RECTANGLE', page)

    const result = graph.flattenTree(page)

    expect(result).toHaveLength(1_000_002)
    expect(result[0]).toEqual({ node: frame, depth: 0 })
    expect(result[1_000_000]).toEqual({ node: leaf, depth: 1 })
    expect(result[1_000_001]).toEqual({ node: sibling, depth: 0 })
  })

  test('flattens deeply nested nodes without recursive calls', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    let parent = graph.createNode('FRAME', page)
    for (let index = 0; index < 30_000; index++) {
      parent = graph.createNode('FRAME', parent.id)
    }

    const result = graph.flattenTree(page)

    expect(result).toHaveLength(30_001)
    expect(result.at(-1)).toEqual({ node: parent, depth: 30_000 })
  })

  test('skips a child already on the path in bad data', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    const outer = graph.createNode('FRAME', page)
    const inner = graph.createNode('FRAME', outer.id)
    const leaf = graph.createNode('RECTANGLE', inner.id)
    inner.childIds.push(outer.id, inner.id, inner.id)

    expect(graph.flattenTree(page).map(({ node, depth }) => [node.id, depth])).toEqual([
      [outer.id, 0],
      [inner.id, 1],
      [leaf.id, 2]
    ])
  })

  test('walks a layer with children once when bad data links it repeatedly', () => {
    const graph = new SceneGraph()
    const page = firstPageId(graph)
    let parent = graph.createNode('FRAME', page)
    for (let index = 0; index < 40; index++) {
      const child = graph.createNode('FRAME', parent.id)
      parent.childIds.push(child.id)
      parent = child
    }
    graph.createNode('RECTANGLE', parent.id)

    expect(graph.flattenTree(page)).toHaveLength(42)
  })
})
