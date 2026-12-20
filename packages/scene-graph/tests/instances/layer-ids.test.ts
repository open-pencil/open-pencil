import { describe, expect, test } from 'bun:test'

import { noop } from 'es-toolkit'

import {
  CommittedGraphEventError,
  SceneGraph,
  type HyperlinkTarget,
  type SceneNode
} from '@open-pencil/scene-graph'
import { boundEndpoint } from '@open-pencil/scene-graph/connectors'
import {
  copyLayerTrees,
  hasLayerOverride,
  instanceLayerId,
  ownLayerId,
  instanceLayerSource,
  isLegacyInstanceLayer,
  migrateInstanceLayers,
  overriddenFields,
  parseInstanceLayerId,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { getInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { remapCopiedReferences } from '@open-pencil/scene-graph/transfer'
import { expectDefined } from '@open-pencil/test-support/assert'

import { observeWrites } from '../helpers/observe'

function solid(r: number, g: number, b: number): SceneNode['fills'] {
  return [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
}

/** Card holds a rectangle, a frame with a label, and an instance of Badge with its own dot. */
function kit() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const dot = graph.createNode('ELLIPSE', badge.id, { name: 'Dot' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const rect = graph.createNode('RECTANGLE', card.id, { name: 'Rect' })
  const frame = graph.createNode('FRAME', card.id, { name: 'Frame' })
  const label = graph.createNode('TEXT', frame.id, { name: 'Label', text: 'Hello' })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Nested' }))
  const instance = expectDefined(graph.createInstance(card.id, page))
  return { graph, page, badge, dot, card, rect, frame, label, nested, instance }
}

describe('ids of the layers inside instances', () => {
  test('spell the instance and the component layers down to them, as Figma ids do', () => {
    const { graph, rect, frame, label, nested, dot, instance } = kit()
    const ids = (node: SceneNode) => graph.getChildren(node.id).map((child) => child.id)
    expect(ids(instance)).toEqual([
      instanceLayerId(instance.id, [rect.id]),
      instanceLayerId(instance.id, [frame.id]),
      instanceLayerId(instance.id, [nested.id])
    ])
    // Paths cross instances, not frames.
    expect(ids(expectDefined(graph.getNode(instanceLayerId(instance.id, [frame.id]))))).toEqual([
      instanceLayerId(instance.id, [label.id])
    ])
    // The component's own nested instance shows Badge through copies named after it.
    expect(ids(nested)).toEqual([instanceLayerId(nested.id, [dot.id])])
    expect(ids(expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id]))))).toEqual([
      instanceLayerId(instance.id, [nested.id, dot.id])
    ])
    expect(parseInstanceLayerId(`I${instance.id};${nested.id};${dot.id}`)).toEqual({
      owner: instance.id,
      path: [nested.id, dot.id]
    })
  })

  test('name the component layer each copy shows, through the copy its component holds', () => {
    const { graph, rect, nested, dot, badge, instance } = kit()
    const copy = (path: string[]) =>
      expectDefined(graph.getNode(instanceLayerId(instance.id, path)))
    expect(instanceLayerSource(graph, copy([rect.id]))?.id).toBe(rect.id)
    expect(instanceLayerSource(graph, copy([nested.id, dot.id]))?.id).toBe(
      instanceLayerId(nested.id, [dot.id])
    )
    // A copy of a nested instance shows that instance's component itself.
    expect(copy([nested.id]).componentId).toBe(badge.id)
  })

  test('record overrides on the outermost instance, by path', () => {
    const { graph, nested, dot, instance } = kit()
    const copy = expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id, dot.id])))
    graph.updateNode(copy.id, { opacity: 0.5 })
    recordInstanceOverride(graph, copy.id, ['opacity'])
    expect(getInstanceOverride(instance.instanceOverrides, [nested.id, dot.id], 'opacity')).toBe(
      0.5
    )
    expect(overriddenFields(graph, copy)).toEqual(new Set(['opacity']))
    const nestedCopy = expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id])))
    expect(nestedCopy.instanceOverrides.layers.size).toBe(0)
  })
})

describe('ids from outside the graph', () => {
  test('never read as a copy or split a path, and stay apart', () => {
    expect(ownLayerId('16:25')).toBe('16:25')
    expect(parseInstanceLayerId(ownLayerId('Ia;b'))).toBeNull()
    expect(ownLayerId('a;b')).not.toBe(ownLayerId('a%3Bb'))
    const id = instanceLayerId('owner', [ownLayerId('a;b'), 'c'])
    expect(parseInstanceLayerId(id)?.path).toEqual([ownLayerId('a;b'), 'c'])
  })
})

describe('synchronizing copies', () => {
  test('keeps overridden fields and takes the rest from the component', () => {
    const { graph, rect, instance } = kit()
    const copyId = instanceLayerId(instance.id, [rect.id])
    graph.updateNode(copyId, { opacity: 0.5 })
    recordInstanceOverride(graph, copyId, ['opacity'])
    graph.updateNode(rect.id, { opacity: 0.25, cornerRadius: 6 })
    graph.syncInstances(expectDefined(instance.componentId))
    expect(graph.getNode(copyId)?.opacity).toBe(0.5)
    expect(graph.getNode(copyId)?.cornerRadius).toBe(6)
  })

  test('adds copies of new component layers and removes copies of deleted ones', () => {
    const { graph, card, rect, instance } = kit()
    const added = graph.createNode('ELLIPSE', card.id, { name: 'Added' })
    graph.deleteNode(rect.id)
    graph.syncInstances(card.id)
    const ids = graph.getChildren(instance.id).map((child) => child.id)
    expect(ids).toContain(instanceLayerId(instance.id, [added.id]))
    expect(ids).not.toContain(instanceLayerId(instance.id, [rect.id]))
  })

  test('moves the copy of a layer moved inside the component, with its overrides', () => {
    const { graph, card, rect, instance } = kit()
    const copy = expectDefined(graph.getNode(instanceLayerId(instance.id, [rect.id])))
    graph.updateNode(copy.id, { opacity: 0.5 })
    recordInstanceOverride(graph, copy.id, ['opacity'])
    const wrapper = graph.createNode('FRAME', card.id, { name: 'Wrapper' })
    graph.reparentNode(rect.id, wrapper.id)

    graph.syncInstances(card.id)

    const wrapperCopy = expectDefined(graph.getNode(instanceLayerId(instance.id, [wrapper.id])))
    expect(graph.getChildren(wrapperCopy.id).map((child) => child.id)).toEqual([copy.id])
    expect(copy.opacity).toBe(0.5)
    expect(overriddenFields(graph, copy)).toEqual(new Set(['opacity']))
  })

  test('follows the component’s nested instance into its component', () => {
    const { graph, badge, nested, instance } = kit()
    const ring = graph.createNode('RECTANGLE', badge.id, { name: 'Ring' })
    graph.syncInstances(badge.id)
    graph.syncInstances(expectDefined(instance.componentId))
    expect(graph.getNode(instanceLayerId(nested.id, [ring.id]))).toBeDefined()
    expect(graph.getNode(instanceLayerId(instance.id, [nested.id, ring.id]))).toBeDefined()
  })

  test('brings back a removed frame’s override when a layer that was in it came back first', () => {
    const { graph, page, card, frame, label, instance } = kit()
    const frameCopy = expectDefined(graph.getNode(instanceLayerId(instance.id, [frame.id])))
    graph.updateNode(frameCopy.id, { opacity: 0.5 })
    recordInstanceOverride(graph, frameCopy.id, ['opacity'])
    graph.reparentNode(frame.id, page)
    graph.syncInstances(card.id)
    graph.reparentNode(label.id, card.id)
    graph.syncInstances(card.id)
    expect(graph.getNode(instanceLayerId(instance.id, [label.id]))).toBeDefined()

    graph.reparentNode(frame.id, card.id)
    graph.syncInstances(card.id)

    const restored = expectDefined(graph.getNode(instanceLayerId(instance.id, [frame.id])))
    expect(restored.opacity).toBe(0.5)
    expect(overriddenFields(graph, restored)).toEqual(new Set(['opacity']))
    expect(graph.getNode(instanceLayerId(instance.id, [label.id]))?.parentId).toBe(instance.id)
  })
})

describe('copying layer trees into another graph', () => {
  test('copies a root once when another root holds it', () => {
    const { graph, frame, label } = kit()
    const target = new SceneGraph()
    const into = target.getPages()[0].id
    const ids = copyLayerTrees(graph, target, [label.id, frame.id], into)
    const copiedLabel = expectDefined(ids.get(label.id))
    expect(target.getNode(copiedLabel)?.parentId).toBe(ids.get(frame.id))
    expect(target.getChildren(into).map((node) => node.id)).toEqual([
      expectDefined(ids.get(frame.id))
    ])
  })

  test('gives copies no id the source has, so renaming their references again changes nothing', () => {
    const source = new SceneGraph()
    const from = source.getPages()[0].id
    const first = source.createNodeWithId('a', 'COMPONENT', from, { name: 'First' })
    const second = source.createNodeWithId('b', 'COMPONENT', from, { name: 'Second' })
    const instance = expectDefined(source.createInstance(first.id, from))
    const generated = ['root', 'page', 'b', 'c', 'd', 'e']
    const target = new SceneGraph(() => generated.shift() ?? 'none')
    const into = target.getPages()[0].id

    const roots = [first.id, second.id, instance.id]
    const ids = copyLayerTrees(source, target, roots, into)
    remapCopiedReferences(target, ids)

    const copy = expectDefined(target.getNode(expectDefined(ids.get(instance.id))))
    expect(copy.componentId).toBe(expectDefined(ids.get(first.id)))
  })
})

describe('swapping a nested instance', () => {
  test('records the swap on the outermost instance and keeps overrides by layer name', () => {
    const { graph, page, nested, dot, instance } = kit()
    const other = graph.createNode('COMPONENT', page, { name: 'Pill' })
    const otherDot = graph.createNode('ELLIPSE', other.id, { name: 'Dot' })
    graph.createNode('RECTANGLE', other.id, { name: 'Only in Pill' })
    const dotCopy = instanceLayerId(instance.id, [nested.id, dot.id])
    graph.updateNode(dotCopy, { visible: false })
    recordInstanceOverride(graph, dotCopy, ['visible'])

    graph.swapInstanceComponent(instanceLayerId(instance.id, [nested.id]), other.id)

    const state = instance.instanceOverrides
    expect(getInstanceOverride(state, [nested.id], 'componentId')).toBe(other.id)
    expect(getInstanceOverride(state, [nested.id, otherDot.id], 'visible')).toBe(false)
    expect(getInstanceOverride(state, [nested.id, dot.id], 'visible')).toBeUndefined()
    const swapped = expectDefined(
      graph.getNode(instanceLayerId(instance.id, [nested.id, otherDot.id]))
    )
    expect(instanceLayerSource(graph, swapped)?.id).toBe(otherDot.id)
    // The carried override's value reaches the new component's layer, as in Figma.
    expect(swapped.visible).toBe(false)
  })

  // The fill is what a swapped instance takes from the component it shows, as Figma's does
  // (tests/components/swapped-fill.test.ts); its other fields stay the layer's it copies.
  test('a swapped nested instance follows the component swapped in, whichever syncs last', () => {
    for (const order of ['pill first', 'card first']) {
      const { graph, page, card, nested, instance } = kit()
      const pill = graph.createNode('COMPONENT', page, { name: 'Pill', fills: solid(0, 0, 1) })
      graph.updateNode(nested.id, { fills: solid(1, 0, 0) })
      const copyId = instanceLayerId(instance.id, [nested.id])
      graph.swapInstanceComponent(copyId, pill.id)

      const components = order === 'pill first' ? [pill, card] : [card, pill]
      for (const component of components) graph.syncInstances(component.id)

      expect(graph.getNode(copyId)?.fills).toEqual(solid(0, 0, 1))
    }
  })

  test('a nested copy takes an edit to the layer it copies through every level', () => {
    const { graph, page, badge, dot, card, nested } = kit()
    const shelf = graph.createNode('COMPONENT', page, { name: 'Shelf' })
    const cardInShelf = expectDefined(graph.createInstance(card.id, shelf.id))
    const outer = expectDefined(graph.createInstance(shelf.id, page))
    graph.updateNode(dot.id, { name: 'Edited dot' })

    graph.syncInstances(badge.id)

    const deep = instanceLayerId(outer.id, [cardInShelf.id, nested.id, dot.id])
    expect(graph.getNode(deep)?.name).toBe('Edited dot')
  })
})

describe('cloning and detaching', () => {
  test('a cloned instance names its copies after itself', () => {
    const { graph, page, rect, nested, dot, instance } = kit()
    const clone = expectDefined(graph.cloneTree(instance.id, page))
    expect(graph.getNode(instanceLayerId(clone.id, [rect.id]))).toBeDefined()
    expect(graph.getNode(instanceLayerId(clone.id, [nested.id, dot.id]))).toBeDefined()
  })

  test('detaching gives the layers ids of their own and makes nested instances owners', () => {
    const { graph, rect, nested, dot, badge, instance } = kit()
    const dotCopy = instanceLayerId(instance.id, [nested.id, dot.id])
    graph.updateNode(dotCopy, { opacity: 0.5 })
    recordInstanceOverride(graph, dotCopy, ['opacity'])

    const frame = expectDefined(graph.detachInstance(instance.id))

    expect(frame.type).toBe('FRAME')
    expect(graph.getNode(instanceLayerId(instance.id, [rect.id]))).toBeUndefined()
    const children = graph.getChildren(frame.id)
    expect(children.some((child) => parseInstanceLayerId(child.id))).toBe(false)
    const adopted = expectDefined(children.find((child) => child.type === 'INSTANCE'))
    expect(adopted.componentId).toBe(badge.id)
    const adoptedDot = expectDefined(graph.getNode(instanceLayerId(adopted.id, [dot.id])))
    expect(adoptedDot.opacity).toBe(0.5)
    expect(getInstanceOverride(adopted.instanceOverrides, [dot.id], 'opacity')).toBe(0.5)
  })

  test('only copies that still link to their source count as the earlier shape', () => {
    const { graph, rect, instance } = kit()
    const added = graph.createNode('RECTANGLE', instance.id, { name: 'Added' })
    const linked = graph.createNode('RECTANGLE', instance.id, { componentId: rect.id })
    expect(isLegacyInstanceLayer(graph, added)).toBe(false)
    expect(isLegacyInstanceLayer(graph, linked)).toBe(true)
  })

  test('migrating a graph already in this shape keeps its nested copies indexed', () => {
    const { graph, badge, nested, instance } = kit()
    migrateInstanceLayers(graph)
    expect(graph.getInstances(badge.id).map((node) => node.id)).toContain(
      instanceLayerId(instance.id, [nested.id])
    )
  })

  test('migrating leaves a graph already in this shape as it is', () => {
    const { graph, nested, instance } = kit()
    const copy = expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id])))
    const state = copy.instanceOverrides
    migrateInstanceLayers(graph)
    expect(copy.instanceOverrides).toBe(state)
  })

  test('a copy that matches no component layer is converted once, as the instance’s own', () => {
    const { graph, page, rect, instance } = kit()
    const removed = graph.createNode('RECTANGLE', page, { name: 'Removed' })
    graph.createNode('RECTANGLE', instance.id, { name: 'Rect', componentId: rect.id })
    // Its layer was deleted from the component after the copy was made.
    const orphan = graph.createNode('RECTANGLE', instance.id, {
      name: 'Footer',
      componentId: removed.id
    })
    graph.deleteNode(removed.id)

    migrateInstanceLayers(graph)

    expect(parseInstanceLayerId(orphan.id)).toBeNull()
    expect(orphan.componentId).toBeNull()
    expect(isLegacyInstanceLayer(graph, orphan)).toBe(false)
  })

  test('migrating keeps a nested instance its owner swapped by path', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const badge = graph.createNode('COMPONENT', page.id, { name: 'Badge' })
    const pill = graph.createNode('COMPONENT', page.id, { name: 'Pill' })
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const nested = graph.createInstance(badge.id, card.id, { name: 'Badge' })
    const instance = graph.createInstance(card.id, page.id)
    if (!nested || !instance) throw new Error('No instance')
    const copyId = instanceLayerId(instance.id, [nested.id])
    graph.swapInstanceComponent(copyId, pill.id)

    migrateInstanceLayers(graph)

    expect(graph.getNode(copyId)?.componentId).toBe(pill.id)
  })

  test('detaching a nested copy detaches the instances it sits in first', () => {
    const { graph, nested, instance } = kit()
    const detached = expectDefined(graph.detachInstance(instanceLayerId(instance.id, [nested.id])))
    expect(detached.type).toBe('FRAME')
    expect(graph.getNode(instance.id)?.type).toBe('FRAME')
  })
})

describe('renaming nodes', () => {
  test('keeps the nodes and their tree under new ids and reports it as delete then create', () => {
    const { graph, frame, label } = kit()
    const [frameId, labelId] = [frame.id, label.id]
    const events: string[] = []
    graph.onNodeEvents({
      deleted: (id) => events.push(`deleted ${id}`),
      created: (node) => events.push(`created ${node.id}`)
    })
    graph.renameNodes(
      new Map([
        [frameId, 'frame'],
        [labelId, 'label']
      ])
    )
    expect(graph.getNode('frame')).toBe(frame)
    expect(frame.childIds).toEqual(['label'])
    expect(graph.getNode('label')?.parentId).toBe('frame')
    expect(graph.getNode(frameId)).toBeUndefined()
    expect(events).toEqual([
      `deleted ${labelId}`,
      `deleted ${frameId}`,
      'created frame',
      'created label'
    ])
  })

  test('finishes a rename before a failing listener hears of it', () => {
    const { graph, frame } = kit()
    const frameId = frame.id
    const renames: Array<ReadonlyMap<string, string>> = []
    graph.observeNodeChanges({
      before: noop,
      created: noop,
      renamed: (sources) => renames.push(sources)
    })
    graph.onNodeEvents({
      created: () => {
        throw new Error('Listener')
      }
    })
    expect(() => graph.renameNodes(new Map([[frameId, 'frame']]))).toThrow(CommittedGraphEventError)
    expect(graph.getNode('frame')).toBe(frame)
    expect(renames).toEqual([new Map([[frameId, 'frame']])])
  })

  test('keeps the document root, an id in use, and each new id to one node', () => {
    const { graph, rect, frame, label } = kit()
    expect(() => graph.renameNodes(new Map([[graph.rootId, 'root']]))).toThrow()
    // Renaming the occupant onto itself does not free its id.
    expect(() =>
      graph.renameNodes(
        new Map([
          [rect.id, frame.id],
          [frame.id, frame.id]
        ])
      )
    ).toThrow()
    expect(() =>
      graph.renameNodes(
        new Map([
          [rect.id, 'taken'],
          [label.id, 'taken']
        ])
      )
    ).toThrow()
    expect(graph.getNode(rect.id)).toBe(rect)
    expect(graph.getNode(frame.id)).toBe(frame)
    expect(graph.getNode(label.id)).toBe(label)
  })

  test('maps a parent’s children once when siblings take each other’s ids', () => {
    const { graph, card, rect, frame } = kit()
    const [rectId, frameId] = [rect.id, frame.id]
    graph.renameNodes(
      new Map([
        [rectId, frameId],
        [frameId, 'moved']
      ])
    )
    expect(card.childIds.slice(0, 2)).toEqual([frameId, 'moved'])
    expect(graph.getNode(frameId)).toBe(rect)
    expect(graph.getNode('moved')).toBe(frame)
  })

  test('moves the children that keep their ids, and reports them, with their parent', () => {
    const { graph, frame, label } = kit()
    const seen = observeWrites(graph)
    const updates: Array<[string, Partial<SceneNode>]> = []
    graph.onNodeEvents({ updated: (id, changes) => updates.push([id, changes]) })
    graph.renameNodes(new Map([[frame.id, 'frame']]))
    seen.stop()
    expect(label.parentId).toBe('frame')
    expect(seen.before.has(label.id)).toBe(true)
    expect(updates).toContainEqual([label.id, { parentId: 'frame' }])
  })

  test('keeps connector ends on the layers they follow', () => {
    const { graph, page, rect, label } = kit()
    const connector = graph.createNode('CONNECTOR', page, {
      connectorStart: boundEndpoint(rect.id, 'RIGHT'),
      connectorEnd: boundEndpoint(label.id, 'LEFT')
    })
    const updates: string[] = []
    graph.onNodeEvents({ updated: (id) => updates.push(id) })
    graph.renameNodes(new Map([[rect.id, 'rect']]))
    expect(connector.connectorStart?.nodeId).toBe('rect')
    expect(connector.connectorEnd?.nodeId).toBe(label.id)
    expect(updates).toContain(connector.id)
  })

  test('keeps text links on the layers they name, and reports the text', () => {
    const { graph, page, rect, label } = kit()
    const rectId = rect.id
    const link = (hyperlink: HyperlinkTarget) => [{ start: 0, length: 4, style: { hyperlink } }]
    const text = graph.createNode('TEXT', page, { text: 'Link' })
    const web = graph.createNode('TEXT', page, {
      text: 'Link',
      styleRuns: link({ type: 'URL', value: rectId })
    })
    const other = graph.createNode('TEXT', page, {
      text: 'Link',
      styleRuns: link({ type: 'NODE', value: label.id })
    })
    graph.renameNodes(new Map([[rectId, 'first']]))
    // Linked only now, after an earlier rename looked for links.
    graph.updateNode(text.id, { styleRuns: link({ type: 'NODE', value: 'first' }) })
    const seen = observeWrites(graph)
    graph.renameNodes(new Map([['first', 'second']]))
    seen.stop()

    expect(text.styleRuns).toEqual(link({ type: 'NODE', value: 'second' }))
    expect(seen.before.has(text.id)).toBe(true)
    expect(seen.touched.has(text.id)).toBe(true)
    expect(web.styleRuns).toEqual(link({ type: 'URL', value: rectId }))
    expect(other.styleRuns).toEqual(link({ type: 'NODE', value: label.id }))
    expect(seen.before.has(other.id)).toBe(false)
  })
})

/**
 * A Badge set whose Small and Large variants each draw a rectangle named Icon, Large an Extra one
 * too, and a Chip set whose variants hold a Badge showing `first` and `second` respectively.
 */
function chipWithBadges(first: 'small' | 'large', second: 'small' | 'large') {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const badges = graph.createNode('COMPONENT_SET', pageId, { name: 'Badge' })
  const small = graph.createNode('COMPONENT', badges.id, { name: 'Size=Small' })
  graph.createNode('RECTANGLE', small.id, { name: 'Icon' })
  const large = graph.createNode('COMPONENT', badges.id, { name: 'Size=Large' })
  graph.createNode('RECTANGLE', large.id, { name: 'Icon' })
  graph.createNode('RECTANGLE', large.id, { name: 'Extra' })
  const sizes = { small, large }
  const chips = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
  const variant = (name: string, size: 'small' | 'large') => {
    const component = graph.createNode('COMPONENT', chips.id, { name })
    expectDefined(graph.createInstance(sizes[size].id, component.id, { name: 'Badge' }))
    return component
  }
  const a = variant('State=A', first)
  const b = variant('State=B', second)
  const chip = expectDefined(graph.createInstance(a.id, pageId))
  const badge = expectDefined(graph.getChildren(chip.id)[0])
  return { graph, chip, badge, a, b, small, large }
}

describe('a nested instance an outer switch keeps', () => {
  test('pairs its layers by the layers they copied, not by a name the user gave them', () => {
    const { graph, chip, badge, b } = chipWithBadges('small', 'large')
    const icon = expectDefined(graph.getChildren(badge.id)[0])
    graph.updateNode(icon.id, { name: 'Custom', opacity: 0.4 })
    recordInstanceOverride(graph, icon.id, ['name', 'opacity'])

    graph.swapInstanceComponent(chip.id, b.id)

    const icons = graph.getChildren(badge.id).filter((node) => node.name !== 'Extra')
    expect(icons.map((node) => node.id)).toEqual([icon.id])
    expect(icon.opacity).toBe(0.4)
    expect(hasLayerOverride(graph, icon, 'opacity')).toBe(true)
  })

  test('gives back what its own switch kept once its id changed with the outer one', () => {
    const { graph, chip, badge, b, small, large } = chipWithBadges('large', 'large')
    const extra = expectDefined(graph.getChildren(badge.id).find((node) => node.name === 'Extra'))
    graph.updateNode(extra.id, { opacity: 0.3 })
    recordInstanceOverride(graph, extra.id, ['opacity'])
    graph.swapInstanceComponent(badge.id, small.id)
    const before = badge.id

    graph.swapInstanceComponent(chip.id, b.id)
    expect(badge.id).not.toBe(before)
    graph.swapInstanceComponent(badge.id, large.id)

    const back = expectDefined(graph.getChildren(badge.id).find((node) => node.name === 'Extra'))
    expect(back.opacity).toBe(0.3)
  })
})

describe('what a switch kept for instances renamed together', () => {
  test('stays with each instance when one takes the other’s id', () => {
    const { graph, small, large } = chipWithBadges('large', 'large')
    const page = graph.getPages()[0].id
    const park = (opacity: number) => {
      const badge = expectDefined(graph.createInstance(large.id, page))
      const extra = expectDefined(graph.getChildren(badge.id).find((node) => node.name === 'Extra'))
      graph.updateNode(extra.id, { opacity })
      recordInstanceOverride(graph, extra.id, ['opacity'])
      graph.swapInstanceComponent(badge.id, small.id)
      return badge
    }
    const first = park(0.3)
    const second = park(0.6)

    graph.renameNodes(
      new Map([
        [first.id, second.id],
        [second.id, 'second']
      ])
    )
    graph.swapInstanceComponent(first.id, large.id)
    graph.swapInstanceComponent(second.id, large.id)

    const extraOf = (badge: SceneNode) =>
      graph.getChildren(badge.id).find((node) => node.name === 'Extra')?.opacity
    expect(extraOf(first)).toBe(0.3)
    expect(extraOf(second)).toBe(0.6)
  })
})
