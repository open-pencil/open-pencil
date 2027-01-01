import { afterEach, beforeAll, expect, test } from 'bun:test'

import {
  boundGuid,
  definitionsOf,
  guidOf,
  variantRecords
} from '#core-tests/helpers/fig/component-sets'
import { savedFigRecords } from '#core-tests/helpers/fig/saved-records'
import {
  asInstance,
  assignedGuids,
  copiesOf,
  recordNamed,
  recordsOf
} from '#core-tests/helpers/fig/variant-properties'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { openTestEditor } from '@open-pencil/test-support/editor'
import { layerNamed } from '@open-pencil/test-support/traversal'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'
import { releaseReaderRecovery } from '#core/kiwi/fig/session/document-state'

type Opened = 'new' | 'all' | 'first-page'
const OPENED: Opened[] = ['new', 'all', 'first-page']

const opened = new Set<SceneGraph>()

beforeAll(initCodec)

afterEach(() => {
  opened.forEach(releaseReaderRecovery)
  opened.clear()
})

function latchDocument(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, {
    name: 'Latch',
    componentPropertyDefinitions: [
      { id: 'latch:dot', name: 'Show dot', type: 'BOOLEAN', defaultValue: 'true' },
      { id: 'latch:state', name: 'State', type: 'VARIANT', defaultValue: 'Open' }
    ]
  })
  for (const State of ['Open', 'Shut']) {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `State=${State}`,
      componentPropertyValues: { State }
    })
    graph.createNode('RECTANGLE', variant.id, {
      name: `${State} dot`,
      componentPropertyReferences: [{ propertyId: 'latch:dot', field: 'VISIBLE' }]
    })
  }
  const placements = { Here: page, Use: graph.addPage('Screens').id }
  for (const [name, parentId] of Object.entries(placements)) {
    const placed = expectDefined(graph.createInstance(set.childIds[1], parentId, { name }), name)
    asInstance(graph, placed.id).setProperties({ 'Show dot#latch:dot': false })
  }
  return graph
}

async function open(bytes: Uint8Array, populate: 'all' | 'first-page' = 'all') {
  const graph = await parseFigFile(bytes.slice().buffer, { populate })
  opened.add(graph)
  return graph
}

async function latchOpened(as: Opened): Promise<SceneGraph> {
  const source = latchDocument()
  return as === 'new' ? source : open(await exportFigFile(source), as)
}

function deleteLayers(graph: SceneGraph, ...names: string[]) {
  const editor = openTestEditor({ graph })
  editor.select(names.map((name) => layerNamed(graph, name).id))
  editor.deleteSelected()
  return editor
}

function dotGuids(records: NodeChange[], state = 'Shut') {
  return {
    defined: definitionsOf(recordNamed(records, `State=${state}`)).map(({ id }) => guidOf(id)),
    bound: boundGuid(recordNamed(records, `${state} dot`), 'VISIBLE'),
    assigned: ['Here', 'Use'].flatMap((name) => assignedGuids(recordNamed(records, name)))
  }
}

function dotSwitchedOn(graph: SceneGraph, name: string) {
  const { id } = layerNamed(graph, name)
  const dotVisible = () => graph.getChildren(id)[0].visible
  const instance = asInstance(graph, id)
  const before = dotVisible()
  const properties = Object.entries(instance.componentProperties)
  for (const [key] of properties) {
    instance.setProperties({ [key]: true })
  }
  return { values: properties.map(([, { value }]) => value), before, after: dotVisible() }
}

const WORKING_DOT = { values: [false], before: false, after: true }

test.each(OPENED)(
  'a deleted variant’s property still switches its instances after two saves (%s)',
  async (as) => {
    const graph = await latchOpened(as)
    deleteLayers(graph, 'State=Shut')
    const first = await exportFigFile(graph)
    const edited = await open(first)
    const editor = openTestEditor({ graph: edited })
    editor.updateNodeWithUndo(layerNamed(edited, 'State=Shut').id, { opacity: 0.5 })
    const second = await exportFigFile(edited)
    for (const bytes of [first, second]) {
      const reopened = await open(bytes)
      expect(dotSwitchedOn(reopened, 'Here')).toEqual(WORKING_DOT)
      expect(dotSwitchedOn(reopened, 'Use')).toEqual(WORKING_DOT)
    }
    expect(dotGuids(recordsOf(second))).toEqual(dotGuids(recordsOf(first)))
  }
)

test.each(OPENED)(
  'a deleted variant’s file names its property by one GUID the set does not have (%s)',
  async (as) => {
    const graph = await latchOpened(as)
    deleteLayers(graph, 'State=Shut')
    const records = await savedFigRecords(graph)
    const { defined, bound, assigned } = dotGuids(records)
    expect(defined).toEqual([expectDefined(bound, 'bound property')])
    expect(assigned).toEqual([bound, bound])
    expect(copiesOf(recordNamed(records, 'State=Shut'))[0].parentPropDefId).toBeUndefined()
    const ofSet = definitionsOf(recordNamed(records, 'Latch')).map(({ id }) => guidOf(id))
    expect(ofSet).not.toContain(bound)
  }
)

test('a deleted variant keeps the GUID its file gave its copy of the property', async () => {
  const bytes = await exportFigFile(latchDocument())
  const [copy] = copiesOf(recordNamed(recordsOf(bytes), 'State=Shut'))
  const graph = await open(bytes)
  deleteLayers(graph, 'State=Shut')
  expect(dotGuids(await savedFigRecords(graph)).defined).toEqual([guidOf(copy.id)])
})

test('a deleted variant brought back by undo links its copies to the set again', async () => {
  const bytes = await exportFigFile(latchDocument())
  const graph = await open(bytes)
  deleteLayers(graph, 'State=Shut').undo.undo()
  const [before, after] = [recordsOf(bytes), await savedFigRecords(graph)].map((records) =>
    variantRecords(records, recordNamed(records, 'Latch')).map(copiesOf)
  )
  expect(after).toEqual(before)
})

test('variants deleted from a set that goes too define their properties apart', async () => {
  const graph = latchDocument()
  const page = graph.getPages()[0].id
  graph.createInstance(layerNamed(graph, 'State=Open').id, page, { name: 'Other' })
  deleteLayers(graph, 'State=Shut')
  deleteLayers(graph, 'State=Open')
  deleteLayers(graph, 'Latch')
  const records = await savedFigRecords(graph)
  const [open, shut] = [dotGuids(records, 'Open'), dotGuids(records, 'Shut')]
  expect(open.defined).toEqual([expectDefined(open.bound, 'open property')])
  expect(shut.defined).toEqual([expectDefined(shut.bound, 'shut property')])
  expect(open.bound).not.toBe(shut.bound)
})

test.each(OPENED)(
  'a file saved with a variant moved out of its set opens again (%s)',
  async (as) => {
    const graph = await latchOpened(as)
    const editor = openTestEditor({ graph })
    editor.reparentNodes([layerNamed(graph, 'State=Shut').id], graph.getPages()[0].id)
    const reopened = await open(await exportFigFile(graph))
    const moved = layerNamed(reopened, 'State=Shut')
    expect(moved.parentId).toBe(reopened.getPages()[0].id)
    for (const name of ['Here', 'Use']) {
      const instance = layerNamed(reopened, name)
      expect(instance.componentId).toBe(moved.id)
      expect(reopened.getChildren(instance.id).map((dot) => dot.visible)).toEqual([false])
    }
  }
)

test('a variant moved out of its set keeps its own GUIDs on its layers in a whole save', async () => {
  const bytes = await exportFigFile(latchDocument())
  const graph = await open(bytes)
  openTestEditor({ graph }).reparentNodes(
    [layerNamed(graph, 'State=Shut').id],
    graph.getPages()[0].id
  )
  releaseFigArchive(graph)
  const { bound, assigned } = dotGuids(await savedFigRecords(graph))
  const saved = dotGuids(recordsOf(bytes))
  expect({ bound, assigned }).toEqual({ bound: saved.bound, assigned: saved.assigned })
})

test('a duplicate of a variant defines the property apart from it once both are deleted', async () => {
  const graph = await latchOpened('all')
  const shut = layerNamed(graph, 'State=Shut')
  const slam = expectDefined(
    graph.cloneTree(shut.id, layerNamed(graph, 'Latch').id, {
      name: 'State=Slam',
      componentPropertyValues: { State: 'Slam' }
    }),
    'duplicate'
  )
  graph.createInstance(slam.id, graph.getPages()[0].id, { name: 'Slam use' })
  deleteLayers(graph, 'State=Shut', 'State=Slam')
  const records = await savedFigRecords(graph)
  const [original, copy] = ['State=Shut', 'State=Slam'].map((name) =>
    definitionsOf(recordNamed(records, name)).map(({ id }) => guidOf(id))
  )
  expect(copy).toHaveLength(1)
  expect(copy).not.toEqual(original)
})

test('a variant added after another was deleted takes none of its property GUIDs', async () => {
  const graph = await latchOpened('all')
  deleteLayers(graph, 'State=Shut')
  graph.cloneTree(layerNamed(graph, 'State=Open').id, layerNamed(graph, 'Latch').id, {
    name: 'State=Ajar'
  })
  releaseFigArchive(graph)
  const records = await savedFigRecords(graph)
  const defined = records.flatMap((record) => copiesOf(record).map(({ id }) => guidOf(id)))
  expect(defined).toHaveLength(new Set(defined).size)
})
