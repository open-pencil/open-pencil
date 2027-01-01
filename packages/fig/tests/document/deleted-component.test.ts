import { describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import {
  createFigDocumentSession,
  figCheckpointNewLayers,
  figCheckpointRecords
} from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { layersUnder, namesUnder } from '@open-pencil/test-support/fig/traversal'

const records: NodeChange[] = [
  { guid: guid(0), type: 'DOCUMENT' },
  { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(0), position: '"' } },
  { guid: guid(3), type: 'SYMBOL', name: 'Button', parentIndex: { guid: guid(1), position: '!' } },
  {
    guid: guid(4),
    type: 'TEXT',
    name: 'Label',
    parentIndex: { guid: guid(3), position: '!' },
    textData: { characters: 'Go' }
  },
  {
    guid: guid(5),
    type: 'INSTANCE',
    parentIndex: { guid: guid(2), position: '!' },
    symbolData: { symbolID: guid(3) }
  }
]

/**
 * Loads the component's page, deletes the component as a bare graph edit (as nothing kept it for
 * instances on an unloaded page), then loads the page using it.
 */
async function loadAfterDeletingTheComponent(resumed: boolean) {
  const bytes = await figArchiveOf(records)
  const opened = createFigDocumentSession(bytes)
  opened.loadPage('1:1')
  const componentId = opened.layerOf('1:3') ?? ''
  opened.graph.deleteNode(componentId)
  const session = resumed
    ? createFigDocumentSession(bytes, {}, { graph: opened.graph, checkpoint: opened.checkpoint() })
    : opened
  session.loadPage('1:2')
  const { graph } = session
  const [instance] = graph.getChildren(session.graphPageId('1:2') ?? '')
  const component = graph.getNode(componentId)
  return {
    componentId,
    instance,
    labels: graph.getChildren(instance.id).map((node) => node.text),
    componentPage: graph.getChildren(session.graphPageId('1:1') ?? ''),
    component,
    componentParent: component?.parentId ? graph.getNode(component.parentId) : undefined,
    firstPage: session.graphPageId('1:1')
  }
}

describe.each([
  ['live', false],
  ['resumed', true]
])('a %s session after a main component is deleted', (_, resumed) => {
  test('builds it on the internal page for the instances a later page places', async () => {
    const { componentId, instance, labels, componentPage, component, componentParent, firstPage } =
      await loadAfterDeletingTheComponent(resumed)
    expect(instance.type).toBe('INSTANCE')
    expect(instance.componentId).toBe(componentId)
    expect(labels).toEqual(['Go'])
    expect(componentPage).toEqual([])
    expect(componentParent?.internalOnly).toBe(true)
    expect(component?.deletedFrom).toEqual(firstPage ? [firstPage] : [])
  })
})

/** A component on the first page, used by instances on a second page and on the internal page. */
const internalUseRecords = (componentPage: 1 | 2): NodeChange[] => [
  { guid: guid(0), type: 'DOCUMENT' },
  { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(0), position: '"' } },
  {
    guid: guid(6),
    type: 'CANVAS',
    internalOnly: true,
    parentIndex: { guid: guid(0), position: '#' }
  },
  {
    guid: guid(3),
    type: 'SYMBOL',
    name: 'Button',
    parentIndex: { guid: guid(componentPage), position: '!' }
  },
  {
    guid: guid(5),
    type: 'INSTANCE',
    parentIndex: { guid: guid(3 - componentPage), position: '!' },
    symbolData: { symbolID: guid(3) }
  },
  {
    guid: guid(7),
    type: 'INSTANCE',
    parentIndex: { guid: guid(6), position: '!' },
    symbolData: { symbolID: guid(3) }
  }
]

/** Opens the first page, deletes the component as a bare graph edit, then loads the internal page. */
async function loadInternalAfterDeleting(componentPage: 1 | 2, resumed: boolean) {
  const bytes = await figArchiveOf(internalUseRecords(componentPage))
  const opened = createFigDocumentSession(bytes)
  opened.loadPage('1:1')
  const componentId = opened.layerOf('1:3') ?? ''
  opened.graph.deleteNode(componentId)
  const session = resumed
    ? createFigDocumentSession(bytes, {}, { graph: opened.graph, checkpoint: opened.checkpoint() })
    : opened
  return { session, componentId, load: () => session.loadPage('1:6') }
}

describe.each([
  ['live', false],
  ['resumed', true]
])('a %s session loading the internal page after a main component is deleted', (_, resumed) => {
  test('builds one deleted from a loaded page on the internal page', async () => {
    const { session, componentId, load } = await loadInternalAfterDeleting(1, resumed)
    load()
    const { graph } = session
    const internal = session.graphPageId('1:6') ?? ''
    const instance = graph.getChildren(internal).find((node) => node.type === 'INSTANCE')
    expect(instance?.componentId).toBe(componentId)
    expect(graph.getNode(componentId)?.parentId).toBe(internal)
    expect(
      graph.getChildren(session.graphPageId('1:1') ?? '').map((node) => node.id)
    ).not.toContain(componentId)
  })

  test('builds one deleted from a page no load has read there too, and not on that page', async () => {
    const { session, componentId, load } = await loadInternalAfterDeleting(2, resumed)
    load()
    session.loadPage('1:2')
    const { graph } = session
    const internal = session.graphPageId('1:6') ?? ''
    const page = session.graphPageId('1:2') ?? ''
    expect(graph.getNode(componentId)?.parentId).toBe(internal)
    expect(graph.getNode(componentId)?.deletedFrom).toEqual([page])
    expect(graph.getChildren(page)).toEqual([])
  })
})

/**
 * An internal page with a set of two variants and a card holding a frame around an instance of
 * the first, which an instance of the card on the first page brings in without the second.
 */
const internalLibraryRecords: NodeChange[] = [
  { guid: guid(0), type: 'DOCUMENT' },
  { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
  {
    guid: guid(2),
    type: 'CANVAS',
    internalOnly: true,
    parentIndex: { guid: guid(0), position: '"' }
  },
  {
    guid: guid(3),
    type: 'FRAME',
    name: 'Set',
    isStateGroup: true,
    parentIndex: { guid: guid(2), position: '!' }
  },
  { guid: guid(4), type: 'SYMBOL', name: 'Kind=A', parentIndex: { guid: guid(3), position: '!' } },
  { guid: guid(5), type: 'SYMBOL', name: 'Kind=B', parentIndex: { guid: guid(3), position: '"' } },
  { guid: guid(6), type: 'SYMBOL', name: 'Card', parentIndex: { guid: guid(2), position: '"' } },
  { guid: guid(7), type: 'FRAME', name: 'Row', parentIndex: { guid: guid(6), position: '!' } },
  {
    guid: guid(8),
    type: 'INSTANCE',
    name: 'Use',
    parentIndex: { guid: guid(7), position: '!' },
    symbolData: { symbolID: guid(4) }
  },
  {
    guid: guid(9),
    type: 'INSTANCE',
    parentIndex: { guid: guid(1), position: '!' },
    symbolData: { symbolID: guid(6) }
  }
]

describe.each([
  ['live', false],
  ['resumed', true]
])(
  'a %s session loading the internal page after layers built from it are deleted',
  (_, resumed) => {
    test.each([
      ['a frame around an instance', ['1:7'], ['Set', 'Kind=A', 'Kind=B', 'Card']],
      ['a variant nothing uses any more', ['1:7', '1:4'], ['Set', 'Kind=B', 'Card']],
      ['a set with a variant not built yet', ['1:7', '1:3'], ['Card']]
    ])('leaves out %s', async (__, deleted, names) => {
      const bytes = await figArchiveOf(internalLibraryRecords)
      const opened = createFigDocumentSession(bytes)
      opened.loadPage('1:1')
      const card = opened.layerOf('1:6') ?? ''
      for (const id of deleted) opened.graph.deleteNode(opened.layerOf(id) ?? '')
      const [placed] = opened.graph.getChildren(opened.graphPageId('1:1') ?? '')
      opened.graph.syncInstance(placed.id)
      const session = resumed
        ? createFigDocumentSession(
            bytes,
            {},
            { graph: opened.graph, checkpoint: opened.checkpoint() }
          )
        : opened
      session.loadPage('1:2')
      const { graph } = session
      expect(namesUnder(graph, session.graphPageId('1:2') ?? '')).toEqual(names)
      expect(graph.getChildren(card)).toEqual([])
      expect(graph.getChildren(placed.id)).toEqual([])
    })
  }
)

/**
 * A component on the first page with a box, a group holding a dot, and an icon instance, used by
 * an instance on a third page, and a holder frame beside it.
 */
const movedChildRecords = (internalOnly: boolean): NodeChange[] => [
  { guid: guid(0), type: 'DOCUMENT' },
  { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(0), position: '"' } },
  { guid: guid(6), type: 'CANVAS', internalOnly, parentIndex: { guid: guid(0), position: '#' } },
  { guid: guid(9), type: 'SYMBOL', name: 'Icon', parentIndex: { guid: guid(1), position: '!' } },
  { guid: guid(3), type: 'SYMBOL', name: 'Button', parentIndex: { guid: guid(1), position: '"' } },
  { guid: guid(8), type: 'FRAME', name: 'Holder', parentIndex: { guid: guid(1), position: '#' } },
  { guid: guid(4), type: 'RECTANGLE', name: 'Box', parentIndex: { guid: guid(3), position: '!' } },
  { guid: guid(11), type: 'FRAME', name: 'Group', parentIndex: { guid: guid(3), position: '"' } },
  {
    guid: guid(12),
    type: 'RECTANGLE',
    name: 'Dot',
    parentIndex: { guid: guid(11), position: '!' }
  },
  {
    guid: guid(10),
    type: 'INSTANCE',
    name: 'Icon',
    parentIndex: { guid: guid(3), position: '#' },
    symbolData: { symbolID: guid(9) }
  },
  {
    guid: guid(7),
    type: 'INSTANCE',
    parentIndex: { guid: guid(6), position: '!' },
    symbolData: { symbolID: guid(3) }
  }
]

describe.each([
  ['live', 'internal', false, true],
  ['resumed', 'internal', true, true],
  ['live', 'another', false, false],
  ['resumed', 'another', true, false]
])(
  'a %s session loading the %s page after a component lost a layer',
  (_, __, resumed, internalOnly) => {
    test.each([
      ['a box moved to another loaded page', 'Box', '1:2'],
      ['a box moved to another frame on its page', 'Box', '1:8'],
      ['an instance moved to another loaded page', 'Icon', '1:2'],
      ['a layer moved out of a frame inside it', 'Dot', '1:2']
    ])('builds it with %s again and leaves that layer where it is', async (_, moved, target) => {
      const bytes = await figArchiveOf(movedChildRecords(internalOnly))
      const opened = createFigDocumentSession(bytes)
      opened.loadPage('1:1')
      opened.loadPage('1:2')
      const componentId = opened.layerOf('1:3') ?? ''
      const movedId = layersUnder(opened.graph, componentId).find((node) => node.name === moved)?.id
      const targetId = opened.graphPageId(target) ?? opened.layerOf(target) ?? ''
      if (!movedId) throw new Error(`No ${moved} in the component`)
      opened.graph.reparentNode(movedId, targetId)
      opened.graph.deleteNode(componentId)
      const session = resumed
        ? createFigDocumentSession(
            bytes,
            {},
            { graph: opened.graph, checkpoint: opened.checkpoint() }
          )
        : opened
      session.loadPage('1:6')
      const { graph } = session
      const instance = graph
        .getChildren(session.graphPageId('1:6') ?? '')
        .find((node) => node.type === 'INSTANCE')
      expect(graph.getNode(movedId)?.parentId).toBe(targetId)
      expect(graph.getNode(graph.getNode(componentId)?.parentId ?? '')?.internalOnly).toBe(true)
      expect(namesUnder(graph, componentId)).toEqual(['Box', 'Group', 'Dot', 'Icon'])
      expect(layersUnder(graph, componentId).map((node) => node.id)).not.toContain(movedId)
      expect(instance && namesUnder(graph, instance.id)).toEqual(['Box', 'Group', 'Dot', 'Icon'])
    })
  }
)

describe.each([
  ['live', false],
  ['resumed', true]
])('a %s session building a component again after it lost a layer', (_, resumed) => {
  test.each([
    ['moved', true],
    ['deleted', false]
  ])('gives the records of a %s group the layers that hold them', async (__, moved) => {
    const bytes = await figArchiveOf(movedChildRecords(true))
    const opened = createFigDocumentSession(bytes)
    opened.loadPage('1:1')
    opened.loadPage('1:2')
    const componentId = opened.layerOf('1:3') ?? ''
    const group = opened.layerOf('1:11') ?? ''
    const dot = opened.layerOf('1:12') ?? ''
    if (moved) opened.graph.reparentNode(group, opened.graphPageId('1:2') ?? '')
    else opened.graph.deleteNode(group)
    opened.graph.deleteNode(componentId)
    const session = resumed
      ? createFigDocumentSession(
          bytes,
          {},
          { graph: opened.graph, checkpoint: opened.checkpoint() }
        )
      : opened
    session.loadPage('1:6')
    const { graph } = session
    const rebuiltGroup = graph.getChildren(componentId).find((node) => node.name === 'Group')
    if (!rebuiltGroup) throw new Error('The component was not built with its group')
    const [rebuiltDot] = graph.getChildren(rebuiltGroup.id)
    const checkpoint = session.checkpoint()
    const records = figCheckpointRecords(checkpoint)
    expect([records.get('1:11'), records.get('1:12')]).toEqual(
      moved ? [group, dot] : [rebuiltGroup.id, rebuiltDot.id]
    )
    expect(figCheckpointNewLayers(checkpoint)).toEqual(
      moved ? [rebuiltGroup.id, rebuiltDot.id] : []
    )
  })
})

describe.each([
  ['live', false],
  ['resumed', true]
])('a %s session after a variant is deleted and its page is read', (_, resumed) => {
  test('neither builds the variant when asked for nor lists it as not built yet', async () => {
    const bytes = await figArchiveOf(internalLibraryRecords)
    const opened = createFigDocumentSession(bytes)
    opened.loadPage('1:1')
    const set = opened.layerOf('1:3') ?? ''
    const variant = opened.layerOf('1:4') ?? ''
    for (const id of ['1:7', '1:4']) opened.graph.deleteNode(opened.layerOf(id) ?? '')
    const [placed] = opened.graph.getChildren(opened.graphPageId('1:1') ?? '')
    opened.graph.syncInstance(placed.id)
    opened.loadPage('1:2')
    const session = resumed
      ? createFigDocumentSession(
          bytes,
          {},
          { graph: opened.graph, checkpoint: opened.checkpoint() }
        )
      : opened
    let accepted = false
    const built = session.loadComponents(['1:4'], () => {
      accepted = true
    })
    expect([built, accepted]).toEqual([false, false])
    expect(session.graph.getNode(variant)).toBeUndefined()
    expect(session.savedVariants(set).filter(({ layerId }) => layerId === undefined)).toEqual([])
  })
})
