import { afterEach, beforeAll, expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'
import { boundGuid, definitionsOf, guidOf } from '#core-tests/helpers/fig/component-sets'
import { savedFigRecords } from '#core-tests/helpers/fig/saved-records'
import {
  asInstance,
  assignedGuids,
  copiesOf,
  LAMP_NAMES,
  lampDocument,
  lampNames,
  lampSwitched,
  recordNamed,
  recordsOf,
  referencedGuids,
  workingLamp
} from '#core-tests/helpers/fig/variant-properties'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { moveVariantPropertiesToSet } from '@open-pencil/scene-graph/components'
import { expectDefined } from '@open-pencil/test-support/assert'
import { openTestEditor } from '@open-pencil/test-support/editor'
import { layerNamed } from '@open-pencil/test-support/traversal'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'
import { releaseReaderRecovery } from '#core/kiwi/fig/session/document-state'

type Opened = 'new' | 'all' | 'first-page'
type Written = 'into its archive' | 'whole'
const OPENED: Opened[] = ['new', 'all', 'first-page']
const WRITTEN: Written[] = ['into its archive', 'whole']
const PLACES = ['in its set', 'deleted'] as const

const opened = new Set<SceneGraph>()

beforeAll(initCodec)

afterEach(() => {
  opened.forEach(releaseReaderRecovery)
  opened.clear()
})

async function open(bytes: Uint8Array, as: Opened = 'all') {
  const populate = as === 'first-page' ? 'first-page' : 'all'
  const graph = await parseFigFile(bytes.slice().buffer, { populate })
  opened.add(graph)
  return graph
}

function save(graph: SceneGraph, written: Written) {
  if (written === 'whole') {
    releaseFigArchive(graph)
  }
  return exportFigFile(graph)
}

function deleteDim(graph: SceneGraph) {
  const editor = openTestEditor({ graph })
  editor.select([layerNamed(graph, 'Mode=Dim').id])
  editor.deleteSelected()
}

async function expectWorkingLamps(bytes: Uint8Array) {
  expect(lampNames(recordsOf(bytes))).toEqual(LAMP_NAMES)
  for (const name of ['Desk', 'Hall']) {
    expect(lampSwitched(await open(bytes), name)).toEqual(workingLamp(name))
  }
}

async function editedFile(edit: (records: NodeChange[]) => void, source = lampDocument()) {
  const parsed = parseFigBuffer((await exportFigFile(source)).slice().buffer)
  edit(parsed.nodeChanges)
  return encodeArchive(parsed)
}

function renamePropertyReferences(record: NodeChange, renamed: ReadonlyMap<string | null, GUID>) {
  const rename = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(rename)
    }
    if (value === null || typeof value !== 'object' || value instanceof Uint8Array) {
      return value
    }
    return Object.fromEntries(
      Object.entries(value).map(([field, item]) => {
        const isReference = field === 'defID' || field === 'defId'
        return [field, isReference ? (renamed.get(guidOf(item)) ?? item) : rename(item)]
      })
    )
  }
  for (const field of [
    'componentPropRefs',
    'parameterConsumptionMap',
    'componentPropAssignments'
  ]) {
    if (record[field]) {
      Object.assign(record, { [field]: rename(record[field]) })
    }
  }
}

function setGuidByCopy(records: NodeChange[]) {
  const copies = ['Mode=Bright', 'Mode=Dim'].flatMap((name) => copiesOf(recordNamed(records, name)))
  return new Map(
    copies.map(({ id, parentPropDefId }) => [guidOf(id), expectDefined(parentPropDefId, 'link')])
  )
}

for (const place of PLACES) {
  for (const written of WRITTEN) {
    test.each(OPENED)(
      `a variant ${place} switches every kind of property after three saves ${written} (%s)`,
      async (as) => {
        let graph =
          as === 'new' ? lampDocument() : await open(await exportFigFile(lampDocument()), as)
        if (place === 'deleted') {
          deleteDim(graph)
        }
        for (const opacity of [0.9, 0.8, 0.7]) {
          graph.updateNode(layerNamed(graph, 'Mode=Dim').id, { opacity })
          const bytes = await save(graph, written)
          await expectWorkingLamps(bytes)
          graph = await open(bytes, as)
        }
      }
    )
  }
}

function nameBulbsAsOlderOpenPencil(records: NodeChange[]) {
  const renamed = setGuidByCopy(records)
  for (const name of ['Bright bulb', 'Dim bulb']) {
    renamePropertyReferences(recordNamed(records, name), renamed)
  }
}

test.each(['all', 'first-page'] as const)(
  'a variant deleted from a file that names the set’s property on its instances still switches (%s)',
  async (as) => {
    const bytes = await editedFile(nameBulbsAsOlderOpenPencil)
    expect(lampNames(recordsOf(bytes)).bulb[0]).toStartWith('undefined here')
    const graph = await open(bytes, as)
    deleteDim(graph)
    await expectWorkingLamps(await exportFigFile(graph))
  }
)

function bindAsFigma(record: NodeChange) {
  delete record.componentPropRefs
  record.parameterConsumptionMap?.entries?.push({
    variableField: 'VARIANT_PROPERTIES',
    variableData: {
      value: {
        expressionValue: { expressionFunction: 'RESOLVE_VARIANT', expressionArguments: [] }
      },
      dataType: 'EXPRESSION',
      resolvedDataType: 'SYMBOL_ID'
    }
  })
}

test.each([
  { names: 'the variant’s copies', as: 'all' },
  { names: 'the variant’s copies', as: 'first-page' },
  { names: 'the set’s properties', as: 'all' },
  { names: 'the set’s properties', as: 'first-page' }
] as const)(
  'deleting a variant changes no more than wrong ids on its instances, which name $names ($as)',
  async ({ names, as }) => {
    let bound: NodeChange | undefined
    const bytes = await editedFile((records) => {
      const bulb = recordNamed(records, 'Dim bulb')
      bindAsFigma(bulb)
      bound = structuredClone(bulb)
      if (names === 'the set’s properties') {
        nameBulbsAsOlderOpenPencil(records)
      }
    })
    const graph = await open(bytes, as)
    deleteDim(graph)
    const saved = await exportFigFile(graph)
    expect(recordNamed(recordsOf(saved), 'Dim bulb')).toEqual(expectDefined(bound, 'bound'))
    for (const name of ['Desk', 'Hall']) {
      expect(lampSwitched(await open(saved), name)).toEqual(workingLamp(name))
    }
  }
)

test('a whole save names a deleted variant’s properties on its instances as Figma does', async () => {
  const bytes = await editedFile((records) => bindAsFigma(recordNamed(records, 'Dim bulb')))
  const graph = await open(bytes)
  deleteDim(graph)
  const saved = await save(graph, 'whole')
  const [before, after] = [bytes, saved].map((file) => recordNamed(recordsOf(file), 'Dim bulb'))
  for (const field of ['VISIBLE', 'OVERRIDDEN_SYMBOL_ID']) {
    expect(boundGuid(after, field)).toBe(expectDefined(boundGuid(before, field), field))
  }
  for (const name of ['Desk', 'Hall']) {
    expect(lampSwitched(await open(saved), name)).toEqual(workingLamp(name))
  }
})

function lampWithFramedBulbs() {
  const graph = lampDocument()
  for (const mode of ['Bright', 'Dim']) {
    const frame = graph.createNode('FRAME', layerNamed(graph, `Mode=${mode}`).id, {
      name: `${mode} socket`
    })
    graph.reparentNode(layerNamed(graph, `${mode} bulb`).id, frame.id)
  }
  return graph
}

test.each(['all', 'first-page'] as const)(
  'an instance in a frame of a deleted variant still swaps in a file that names the set’s property (%s)',
  async (as) => {
    const graph = await open(
      await editedFile(nameBulbsAsOlderOpenPencil, lampWithFramedBulbs()),
      as
    )
    deleteDim(graph)
    const reopened = await open(await exportFigFile(graph))
    for (const name of ['Desk', 'Hall']) {
      const lamp = layerNamed(reopened, name)
      const socket = expectDefined(reopened.getChildren(lamp.id).at(-1), 'socket')
      const bulbMain = () => {
        const [bulb] = reopened.getChildren(socket.id)
        return reopened.getNode(bulb.componentId ?? '')?.name
      }
      expect(bulbMain()).toBe('Long')
      const instance = asInstance(reopened, lamp.id)
      const key = Object.keys(instance.componentProperties).find((id) => id.startsWith('Bulb#'))
      instance.setProperties({ [expectDefined(key, 'Bulb')]: layerNamed(reopened, 'Round').id })
      expect(bulbMain()).toBe('Round')
    }
  }
)

// Figma numbers a property and a variable's mode apart, so a file can give both one GUID.
test.each(['all', 'first-page'] as const)(
  'a set whose property shares a mode’s GUID keeps it when a variant is added and another deleted (%s)',
  async (as) => {
    const source = lampDocument()
    source.createVariable('Gap', 'FLOAT', source.createCollection('Room').id, 4)
    const parsed = parseFigBuffer((await exportFigFile(source)).slice().buffer)
    const records = parsed.nodeChanges
    const modes = recordNamed(records, 'Room').variableSetModes as { id?: GUID }[]
    const mode = expectDefined(modes[0].id, 'mode')
    const [glow] = copiesOf(recordNamed(records, 'Lamp'))
    const saved = guidOf(glow.id)
    glow.id = mode
    for (const name of ['Mode=Bright', 'Mode=Dim']) {
      for (const copy of copiesOf(recordNamed(records, name))) {
        if (guidOf(copy.parentPropDefId) === saved) {
          copy.parentPropDefId = mode
        }
      }
    }
    const dimCopies = copiesOf(recordNamed(records, 'Mode=Dim')).map(({ id }) => guidOf(id))
    const graph = await open(encodeArchive(parsed), as)
    graph.cloneTree(layerNamed(graph, 'Mode=Bright').id, layerNamed(graph, 'Lamp').id, {
      name: 'Mode=Warm'
    })
    deleteDim(graph)
    const bytes = await exportFigFile(graph)
    await expectWorkingLamps(bytes)
    const after = recordsOf(bytes)
    expect(guidOf(copiesOf(recordNamed(after, 'Mode=Warm'))[0].parentPropDefId)).toBe(guidOf(mode))
    expect(guidOf(copiesOf(recordNamed(after, 'Lamp'))[0].id)).toBe(guidOf(mode))
    expect(copiesOf(recordNamed(after, 'Mode=Dim')).map(({ id }) => guidOf(id))).toEqual(dimCopies)
  }
)

const fileFromOlderOpenPencil = () =>
  editedFile((records) => {
    const renamed = setGuidByCopy(records)
    for (const record of records) {
      renamePropertyReferences(record, renamed)
    }
    for (const name of ['Mode=Bright', 'Mode=Dim']) {
      delete recordNamed(records, name).componentPropDefs
    }
  })

function addSwitchable(graph: SceneGraph, propertyId: string) {
  return graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Mode=Night',
    componentPropertyDefinitions: [
      { id: propertyId, name: 'Stars', type: 'BOOLEAN', defaultValue: 'true' }
    ]
  })
}

test('every variant gets a copy of the property a component brings into an opened set', async () => {
  const source = lampDocument()
  addSwitchable(source, 'night:stars')
  const graph = await open(await exportFigFile(source))
  const set = layerNamed(graph, 'Lamp')
  graph.reparentNode(layerNamed(graph, 'Mode=Night').id, set.id)
  moveVariantPropertiesToSet(graph, set.id)
  const records = await savedFigRecords(graph)
  const stars = expectDefined(
    definitionsOf(recordNamed(records, 'Lamp')).find(({ name }) => name === 'Stars'),
    'Stars'
  )
  for (const name of ['Mode=Bright', 'Mode=Dim', 'Mode=Night']) {
    const linked = copiesOf(recordNamed(records, name)).map((copy) => guidOf(copy.parentPropDefId))
    expect(linked).toContain(guidOf(stars.id))
  }
})

test.each(['all', 'first-page'] as const)(
  'a layer edited in a file without copies keeps naming the set’s property (%s)',
  async (as) => {
    const bytes = await fileFromOlderOpenPencil()
    const graph = await open(bytes, as)
    addSwitchable(graph, 'prop:new')
    for (const name of ['Dim bulb', 'Dim glow', 'Desk']) {
      graph.updateNode(layerNamed(graph, name).id, { opacity: 0.5 })
    }
    graph.updateNode(layerNamed(graph, 'Lamp').id, { opacity: 0.5 })
    const saved = await exportFigFile(graph)
    const [before, after] = [bytes, saved].map(recordsOf)
    expect(copiesOf(recordNamed(after, 'Mode=Dim'))).toEqual([])
    for (const name of ['Dim bulb', 'Dim glow']) {
      expect(referencedGuids(recordNamed(after, name))).toEqual(
        referencedGuids(recordNamed(before, name))
      )
    }
    expect(assignedGuids(recordNamed(after, 'Desk'))).toEqual(
      assignedGuids(recordNamed(before, 'Desk'))
    )
    for (const name of ['Desk', 'Hall']) {
      expect(lampSwitched(await open(saved), name)).toEqual(workingLamp(name))
    }
  }
)

test('a layer edited in a variant that defines its property itself keeps naming it', async () => {
  const bytes = await editedFile((records) => {
    const renamed = setGuidByCopy(records)
    const set = recordNamed(records, 'Lamp')
    const own = definitionsOf(set).filter(({ type }) => type !== 'VARIANT')
    set.componentPropDefs = definitionsOf(set).filter(({ type }) => type === 'VARIANT')
    delete recordNamed(records, 'Mode=Bright').componentPropDefs
    recordNamed(records, 'Mode=Dim').componentPropDefs = own
    for (const record of records) {
      renamePropertyReferences(record, renamed)
    }
  })
  const graph = await open(bytes)
  for (const name of ['Dim bulb', 'Desk']) {
    graph.updateNode(layerNamed(graph, name).id, { opacity: 0.5 })
  }
  addSwitchable(graph, 'prop:new')
  const records = await savedFigRecords(graph)
  expect(lampNames(records)).toMatchObject({ bulb: LAMP_NAMES.bulb, desk: LAMP_NAMES.desk })
})

test.each(['all', 'first-page'] as const)(
  'a variant deleted from a file without copies still switches its instances (%s)',
  async (as) => {
    const graph = await open(await fileFromOlderOpenPencil(), as)
    deleteDim(graph)
    const saved = await exportFigFile(graph)
    for (const name of ['Desk', 'Hall']) {
      expect(lampSwitched(await open(saved), name)).toEqual(workingLamp(name))
    }
  }
)

test('a whole save gives a variant deleted from a file without copies ids of its own', async () => {
  const graph = await open(await fileFromOlderOpenPencil())
  deleteDim(graph)
  await expectWorkingLamps(await save(graph, 'whole'))
})
