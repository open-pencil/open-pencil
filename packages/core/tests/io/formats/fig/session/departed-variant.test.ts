import { afterEach, beforeAll, expect, test } from 'bun:test'

import {
  boundGuid,
  definitionsOf,
  guidOf,
  type SavedCopy,
  variantRecords
} from '#core-tests/helpers/fig/component-sets'
import { disposeEditors, openEditor } from '#core-tests/helpers/open-editor'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { releaseReaderRecovery } from '#core/kiwi/fig/session/document-state'

type Opened = 'new' | 'all' | 'first-page'
const OPENED: Opened[] = ['new', 'all', 'first-page']

const opened = new Set<SceneGraph>()

beforeAll(initCodec)

afterEach(() => {
  disposeEditors()
  opened.forEach(releaseReaderRecovery)
  opened.clear()
})

const asInstance = (graph: SceneGraph, id: string) =>
  new FigmaAPI(graph).wrapNode(id) as FigmaInstanceNode

function named(graph: SceneGraph, name: string) {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  )
}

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
  const editor = openEditor({ graph })
  editor.select(names.map((name) => named(graph, name).id))
  editor.deleteSelected()
  return editor
}

const recordsOf = (bytes: Uint8Array) => parseFigBuffer(bytes.slice().buffer).nodeChanges

const recordNamed = (records: NodeChange[], name: string) =>
  expectDefined(
    records.find((record) => record.name === name),
    name
  )

const copiesOf = (record: NodeChange) => (record.componentPropDefs ?? []) as SavedCopy[]

function dotGuids(records: NodeChange[], state = 'Shut') {
  const assignedBy = (name: string) =>
    ((recordNamed(records, name).componentPropAssignments ?? []) as { defID?: unknown }[]).map(
      ({ defID }) => guidOf(defID)
    )
  return {
    defined: definitionsOf(recordNamed(records, `State=${state}`)).map(({ id }) => guidOf(id)),
    bound: boundGuid(recordNamed(records, `${state} dot`), 'VISIBLE'),
    assigned: [...assignedBy('Here'), ...assignedBy('Use')]
  }
}

function dotSwitchedOn(graph: SceneGraph, name: string) {
  const { id } = named(graph, name)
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
    const editor = openEditor({ graph: edited })
    editor.updateNodeWithUndo(named(edited, 'State=Shut').id, { opacity: 0.5 })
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
    const records = recordsOf(await exportFigFile(graph))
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
  expect(dotGuids(recordsOf(await exportFigFile(graph))).defined).toEqual([guidOf(copy.id)])
})

test('a deleted variant brought back by undo links its copies to the set again', async () => {
  const bytes = await exportFigFile(latchDocument())
  const graph = await open(bytes)
  deleteLayers(graph, 'State=Shut').undo.undo()
  const [before, after] = [recordsOf(bytes), recordsOf(await exportFigFile(graph))].map((records) =>
    variantRecords(records, recordNamed(records, 'Latch')).map(copiesOf)
  )
  expect(after).toEqual(before)
})

test('variants deleted from a set that goes too define their properties apart', async () => {
  const graph = latchDocument()
  const page = graph.getPages()[0].id
  graph.createInstance(named(graph, 'State=Open').id, page, { name: 'Other' })
  deleteLayers(graph, 'State=Shut')
  deleteLayers(graph, 'State=Open')
  deleteLayers(graph, 'Latch')
  const records = recordsOf(await exportFigFile(graph))
  const [open, shut] = [dotGuids(records, 'Open'), dotGuids(records, 'Shut')]
  expect(open.defined).toEqual([expectDefined(open.bound, 'open property')])
  expect(shut.defined).toEqual([expectDefined(shut.bound, 'shut property')])
  expect(open.bound).not.toBe(shut.bound)
})

test.each(OPENED)(
  'a file saved with a variant moved out of its set opens again (%s)',
  async (as) => {
    const graph = await latchOpened(as)
    const editor = openEditor({ graph })
    editor.reparentNodes([named(graph, 'State=Shut').id], graph.getPages()[0].id)
    const reopened = await open(await exportFigFile(graph))
    const moved = named(reopened, 'State=Shut')
    expect(moved.parentId).toBe(reopened.getPages()[0].id)
    for (const name of ['Here', 'Use']) {
      const instance = named(reopened, name)
      expect(instance.componentId).toBe(moved.id)
      expect(reopened.getChildren(instance.id).map((dot) => dot.visible)).toEqual([false])
    }
  }
)
