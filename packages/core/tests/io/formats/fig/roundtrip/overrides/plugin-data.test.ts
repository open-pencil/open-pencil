import { beforeAll, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createFigDocumentSession, parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { EMPTY_EXPORT_RUNTIME } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readListingPart, withListingPart } from '@open-pencil/scene-graph/behaviours'
import { hasLayerOverride, isClaimablePluginData } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { openTestEditor } from '@open-pencil/test-support/editor'
import { guid } from '@open-pencil/test-support/fig/guid'

import { ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import { writePatchedFigFile } from '#core/io/formats/fig/export/patch'
import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

beforeAll(initCodec)

function data(value: string) {
  return [
    { pluginID: 'sample-a', key: 'state', value },
    { pluginID: 'sample-b', key: 'state', value },
    { pluginID: 'shared-demo', key: 'shared-demo/state', value },
    { pluginID: 'shared_demo', key: 'shared_demo/state', value }
  ]
}

function layer(id: number, parent: number, type: NodeChange['type'], name: string): NodeChange {
  return {
    guid: guid(id),
    type,
    name,
    pluginData: data(name),
    parentIndex: { guid: guid(parent), position: String(id) },
    size: { x: 80, y: 20 }
  }
}

function archive(deep = data('deep'), inner = data('inner')) {
  const label = { guids: [guid(4)] }
  return archiveOfRecords([
    { guid: guid(1), type: 'DOCUMENT' },
    layer(2, 1, 'CANVAS', 'Page'),
    layer(3, 2, 'SYMBOL', 'Leaf'),
    { ...layer(4, 3, 'TEXT', 'Label'), textData: { characters: 'Default' } },
    layer(5, 2, 'SYMBOL', 'Panel'),
    {
      ...layer(6, 5, 'INSTANCE', 'Embedded'),
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: label, pluginData: inner }]
      } as NodeChange['symbolData']
    },
    {
      ...layer(7, 2, 'INSTANCE', 'Example'),
      symbolData: {
        symbolID: guid(5),
        symbolOverrides: [
          { guidPath: { guids: [guid(6)] }, pluginData: data('outer') },
          {
            guidPath: { guids: [guid(6), guid(4)] },
            pluginData: deep,
            textData: { characters: 'Edited' }
          }
        ]
      } as NodeChange['symbolData']
    },
    { ...layer(8, 2, 'INSTANCE', 'Control'), symbolData: { symbolID: guid(5) } },
    {
      ...layer(9, 2, 'INSTANCE', 'Direct'),
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: label, pluginData: data('direct') }]
      } as NodeChange['symbolData']
    }
  ])
}

function descendant(graph: SceneGraph, name: string, depth: number) {
  let node = expectDefined(
    graph.getChildren(graph.getPages()[0].id).find((child) => child.name === name)
  )
  for (let i = 0; i < depth; i++) node = expectDefined(graph.getChildren(node.id).at(0))
  return node
}

async function check(file: ArrayBuffer, expected: ReturnType<typeof data>) {
  const records = parseFigBuffer(file).nodeChanges
  const record = (name: string) => expectDefined(records.find((item) => item.name === name))
  const overrides = (name: string) =>
    symbolOverridesOf(record(name)).filter((item) => item.pluginData)
  const label = expectDefined(record('Label').guid)
  const embedded = expectDefined(record('Embedded').guid)
  for (const [name, value] of Object.entries({ Embedded: 'inner', Direct: 'direct' })) {
    const entries = overrides(name)
    expect(entries).toHaveLength(1)
    expect(entries[0].guidPath?.guids).toEqual([label])
    expect(entries[0].pluginData).toEqual(data(value))
  }
  expect(overrides('Control')).toHaveLength(0)
  for (const name of ['Leaf', 'Label', 'Panel', 'Embedded', 'Example', 'Control', 'Direct'])
    expect(record(name).pluginData).toEqual(expect.arrayContaining(data(name)))
  const outer = overrides('Example')
  expect(outer).toHaveLength(2)
  const at = (depth: number) => outer.find((item) => item.guidPath?.guids?.length === depth)
  expect(at(1)?.guidPath?.guids).toEqual([embedded])
  expect(at(2)?.guidPath?.guids).toEqual([embedded, label])
  expect(at(1)?.pluginData).toEqual(data('outer'))
  expect(at(2)?.pluginData).toEqual(expected)
  const graph = await parseFigFile(file)
  const deep = descendant(graph, 'Example', 2)
  expect(deep.text).toBe('Edited')
  expect(deep.pluginData.filter(isClaimablePluginData)).toEqual(
    expected
      .filter(({ value }) => value !== '')
      .map(({ pluginID, key, value }) => ({ pluginId: pluginID, key, value }))
  )
  expect(descendant(graph, 'Control', 2).pluginData[0]?.value).toBe('inner')
}

async function patch(graph: SceneGraph) {
  const stream = expectDefined(await writePatchedFigFile(graph, EMPTY_EXPORT_RUNTIME))
  return new Response(stream).arrayBuffer()
}

test('a full write keeps plugin data at each override path', async () => {
  const graph = await parseFigFile(archive())
  expect(descendant(graph, 'Example', 2).pluginData[0]?.value).toBe('deep')
  releaseFigPopulationWorker(graph)
  await check((await exportFigFile(graph)).slice().buffer, data('deep'))
})

for (const [key, value] of [
  ['state', 'changed'],
  ['extra', 'added'],
  ['state', '']
]) {
  test(`patch a nested plugin entry: ${key} = "${value}"`, async () => {
    const graph = await parseFigFile(archive())
    const api = new FigmaAPI(graph)
    const label = expectDefined(api.getNodeById(descendant(graph, 'Example', 2).id))
    label.setSharedPluginData('shared_demo', key, value)
    const expected = data('deep').filter((entry) => entry.key !== `shared_demo/${key}`)
    expected.push({ pluginID: 'shared_demo', key: `shared_demo/${key}`, value })
    await check(await patch(graph), expected)
  })
}

test('an override names only the entries it changes, and the rest follow the component', async () => {
  const claimed = [
    { pluginID: 'sample-a', key: 'state', value: 'deep' },
    { pluginID: 'sample-b', key: 'state', value: '' }
  ]
  const graph = await parseFigFile(archive(claimed))
  const copy = descendant(graph, 'Example', 2)
  const values = (node: typeof copy) =>
    Object.fromEntries(
      node.pluginData
        .filter(isClaimablePluginData)
        .map(({ pluginId, key, value }) => [`${pluginId}:${key}`, value])
    )
  const shown = {
    'sample-a:state': 'deep',
    'shared-demo:shared-demo/state': 'inner',
    'shared_demo:shared_demo/state': 'inner'
  }
  expect(values(copy)).toEqual(shown)

  const api = new FigmaAPI(graph)
  const source = expectDefined(api.getNodeById(descendant(graph, 'Panel', 2).id))
  source.setSharedPluginData('shared_demo', 'state', 'edited')
  source.setSharedPluginData('shared_demo', 'later', 'added')
  graph.syncInstance(descendant(graph, 'Example', 0).id)
  const followed = {
    ...shown,
    'shared_demo:shared_demo/state': 'edited',
    'shared_demo:shared_demo/later': 'added'
  }
  expect(values(descendant(graph, 'Example', 2))).toEqual(followed)

  releaseFigPopulationWorker(graph)
  const file = (await exportFigFile(graph)).slice().buffer
  const example = expectDefined(
    parseFigBuffer(file).nodeChanges.find((item) => item.name === 'Example')
  )
  const deep = symbolOverridesOf(example).find((item) => item.guidPath?.guids?.length === 2)
  expect(deep?.pluginData).toEqual(claimed)
  expect(values(descendant(await parseFigFile(file), 'Example', 2))).toEqual(followed)
})

test('an empty override changes nothing', async () => {
  const graph = await parseFigFile(archive([]))
  expect(descendant(graph, 'Example', 2).pluginData[0]?.value).toBe('inner')
})

test('a plugin override leaves what OpenPencil keeps in plugin data to the layer', async () => {
  const graph = await parseFigFile(archive())
  const source = descendant(graph, 'Leaf', 1)
  graph.updateNode(source.id, { textDirection: 'RTL' })
  releaseFigPopulationWorker(graph)
  const rtl = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const copy = descendant(rtl, 'Control', 2)
  expect(copy.textDirection).toBe('RTL')
  const api = new FigmaAPI(rtl)
  expectDefined(api.getNodeById(copy.id)).setPluginData('local', 'own')
  releaseFigPopulationWorker(rtl)
  const claimed = await parseFigFile((await exportFigFile(rtl)).slice().buffer)
  expect(descendant(claimed, 'Control', 2).textDirection).toBe('RTL')

  // A direction the component drops later is not held by the copy's plugin data.
  claimed.updateNode(descendant(claimed, 'Leaf', 1).id, { textDirection: 'LTR' })
  claimed.syncInstance(descendant(claimed, 'Panel', 1).id)
  claimed.syncInstance(descendant(claimed, 'Control', 0).id)
  releaseFigPopulationWorker(claimed)
  const reopened = await parseFigFile((await exportFigFile(claimed)).slice().buffer)
  const last = descendant(reopened, 'Control', 2)
  expect(last.textDirection).toBe('LTR')
  expect(expectDefined(new FigmaAPI(reopened).getNodeById(last.id)).getPluginData('local')).toBe(
    'own'
  )
})

test('writing an unchanged non-final key leaves the copy without an override', async () => {
  const inner = [...data('inner'), { pluginID: 'open-pencil', key: 'local', value: 'kept' }]
  const graph = await parseFigFile(archive(data('deep'), inner))
  const copy = descendant(graph, 'Control', 2)
  const label = expectDefined(new FigmaAPI(graph).getNodeById(copy.id))
  expect(label.getSharedPluginData('shared_demo', 'state')).toBe('inner')
  label.setSharedPluginData('shared_demo', 'state', 'inner')
  const records = parseFigBuffer(await patch(graph)).nodeChanges
  const control = expectDefined(records.find((item) => item.name === 'Control'))
  expect(symbolOverridesOf(control).filter((item) => item.pluginData)).toHaveLength(0)
})

test.each([
  { values: ['same'], write: 'same', claimed: false },
  { values: ['same', 'same'], write: 'same', claimed: false },
  { values: ['same', 'other'], write: 'same', claimed: true },
  { values: ['same'], write: 'changed', claimed: true }
])('legacy shared entries $values written as $write', async ({ values, write, claimed }) => {
  const inner = values.map((value) => ({ pluginID: 'demo', key: 'state', value }))
  const graph = await parseFigFile(archive(data('deep'), inner))
  const copy = descendant(graph, 'Control', 2)
  const label = expectDefined(new FigmaAPI(graph).getNodeById(copy.id))
  expect(label.getSharedPluginData('demo', 'state')).toBe('same')
  label.setSharedPluginData('demo', 'state', write)
  expect(hasLayerOverride(graph, copy, 'pluginData/demo/demo/state')).toBe(claimed)
  const patched = await patch(graph)
  releaseFigPopulationWorker(graph)
  for (const file of [patched, (await exportFigFile(graph)).slice().buffer]) {
    const records = parseFigBuffer(file).nodeChanges
    const embedded = expectDefined(records.find((item) => item.name === 'Embedded'))
    // A repeated key reads as its first entry.
    const [saved] = symbolOverridesOf(embedded).flatMap((item) => item.pluginData ?? [])
    expect(saved).toEqual(inner[0])
    const control = expectDefined(records.find((item) => item.name === 'Control'))
    const entries = symbolOverridesOf(control).flatMap((item) => item.pluginData ?? [])
    const renamed = [
      { pluginID: 'demo', key: 'state', value: '' },
      { pluginID: 'demo', key: 'demo/state', value: write }
    ]
    expect(entries).toEqual(claimed ? renamed : [])
    const reopened = await parseFigFile(file)
    const target = descendant(reopened, 'Control', 2)
    const label = expectDefined(new FigmaAPI(reopened).getNodeById(target.id))
    expect(label.getSharedPluginData('demo', 'state')).toBe(write)
  }
})

test('even an unchanged plugin value requires an editable copy', async () => {
  const graph = await parseFigFile(archive())
  const root = descendant(graph, 'Control', 0)
  graph.updateNode(root.id, {
    librarySource: {
      identity: { libraryId: 'library', assetKey: root.id, revisionId: 'r1' },
      sourceNodeId: 'source',
      readOnly: true
    }
  })
  const copy = descendant(graph, 'Control', 2)
  const label = expectDefined(new FigmaAPI(graph).getNodeById(copy.id))
  expect(() => label.setSharedPluginData('shared_demo', 'state', 'inner')).toThrow(
    ReadOnlyLibraryDefinitionError
  )
  expect(hasLayerOverride(graph, copy, 'pluginData/shared_demo/shared_demo/state')).toBe(false)
})

test('a later page keeps its instance data after a component plugin edit', () => {
  const file = archiveOfRecords([
    { guid: guid(1), type: 'DOCUMENT' },
    layer(2, 1, 'CANVAS', 'First'),
    layer(3, 2, 'SYMBOL', 'Component'),
    layer(4, 1, 'CANVAS', 'Second'),
    { ...layer(5, 4, 'INSTANCE', 'Copy'), symbolData: { symbolID: guid(3) } }
  ])
  const session = createFigDocumentSession(file)
  const { graph, pages } = session
  session.loadPage(pages[0].id)
  const component = graph.getChildren(expectDefined(session.graphPageId(pages[0].id)))[0]
  const api = new FigmaAPI(graph)
  expectDefined(api.getNodeById(component.id)).setPluginData('local', 'changed')
  session.loadPage(pages[1].id)
  const copy = graph.getChildren(expectDefined(session.graphPageId(pages[1].id)))[0]
  const instance = expectDefined(api.getNodeById(copy.id))
  expect(instance.getSharedPluginData('shared_demo', 'state')).toBe('Copy')
  expect(instance.getPluginData('local')).toBe('')
})

test('a private edit claims only the edited copy and keeps its shared data', async () => {
  const graph = await parseFigFile(archive())
  const api = new FigmaAPI(graph)
  const control = expectDefined(api.getNodeById(descendant(graph, 'Control', 2).id))
  control.setSharedPluginData('shared_demo', 'missing', '')
  control.setSharedPluginData('shared_demo', 'state', 'inner')
  const label = expectDefined(api.getNodeById(descendant(graph, 'Example', 2).id))
  label.setPluginData('local', 'first')
  label.setPluginData('local', 'second')
  graph.syncInstance(descendant(graph, 'Example', 0).id)
  await check(await patch(graph), [
    ...data('deep'),
    { pluginID: 'open-pencil', key: 'local', value: 'second' }
  ])
})

test('reset removes the outer claim and restores the nested layer data', async () => {
  const graph = await parseFigFile(archive())
  const example = descendant(graph, 'Example', 0)
  expectDefined(new FigmaAPI(graph).getNodeById(example.id)).resetOverrides()
  expect(descendant(graph, 'Example', 2).pluginData[0]?.value).toBe('inner')
})

test('undo and redo restore the first plugin override on an inherited copy', async () => {
  const graph = await parseFigFile(archive())
  const editor = openTestEditor({ graph })
  const api = new FigmaAPI(graph)
  const label = expectDefined(api.getNodeById(descendant(graph, 'Control', 2).id))
  editor.recordEdit({ label: 'Set state' }, () =>
    label.setSharedPluginData('shared_demo', 'state', 'own')
  )
  const savedState = async () => {
    const reopened = await parseFigFile(await patch(graph))
    const copy = descendant(reopened, 'Control', 2)
    return expectDefined(new FigmaAPI(reopened).getNodeById(copy.id)).getSharedPluginData(
      'shared_demo',
      'state'
    )
  }
  expect(await savedState()).toBe('own')
  editor.undo.undo()
  expect(await savedState()).toBe('inner')
  editor.undo.redo()
  expect(await savedState()).toBe('own')
})

test('a plugin override keeps its entries while a content mark follows the layer', async () => {
  const graph = await parseFigFile(archive())
  const source = descendant(graph, 'Leaf', 1)
  graph.updateNode(source.id, { pluginData: withListingPart(source, 'label') })
  graph.syncInstance(descendant(graph, 'Panel', 1).id)
  graph.syncInstance(descendant(graph, 'Example', 0).id)
  const label = descendant(graph, 'Example', 2)
  expect(readListingPart(label)).toBe('label')
  expect(label.pluginData[0]?.value).toBe('deep')
  releaseFigPopulationWorker(graph)
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  expect(readListingPart(descendant(reopened, 'Example', 2))).toBe('label')
})

test('a later page gives its copies the plugin data its component has now', () => {
  const session = createFigDocumentSession(
    archiveOfRecords([
      { guid: guid(1), type: 'DOCUMENT' },
      layer(2, 1, 'CANVAS', 'First'),
      layer(3, 2, 'SYMBOL', 'Component'),
      layer(4, 3, 'FRAME', 'Box'),
      layer(5, 1, 'CANVAS', 'Second'),
      {
        ...layer(6, 5, 'INSTANCE', 'Copy'),
        symbolData: {
          symbolID: guid(3),
          symbolOverrides: [
            {
              guidPath: { guids: [guid(4)] },
              pluginData: [{ pluginID: 'sample-a', key: 'state', value: 'own' }]
            }
          ]
        } as NodeChange['symbolData']
      }
    ])
  )
  const { graph, pages } = session
  const first = (page: number) =>
    graph.getChildren(expectDefined(session.graphPageId(pages[page].id)))[0]
  session.loadPage(pages[0].id)
  const api = new FigmaAPI(graph)
  const box = expectDefined(api.getNodeById(graph.getChildren(first(0).id)[0].id))
  box.setSharedPluginData('shared_demo', 'state', 'edited')
  session.loadPage(pages[1].id)
  const copy = graph.getChildren(first(1).id)[0]
  expect(copy.pluginData.find(({ pluginId }) => pluginId === 'sample-a')?.value).toBe('own')
  const shown = expectDefined(api.getNodeById(copy.id))
  expect(shown.getSharedPluginData('shared_demo', 'state')).toBe('edited')
})

test('a plugin override is listed, and an unchanged value is not', async () => {
  const graph = await parseFigFile(archive())
  const api = new FigmaAPI(graph)
  const control = expectDefined(api.getNodeById(descendant(graph, 'Control', 0).id))
  const copy = descendant(graph, 'Control', 2)
  const listed = () =>
    expectDefined(control.overrides)
      .filter(({ id }) => id === copy.id)
      .map((item) => item.overriddenFields)
  expect(listed()).toEqual([])
  expectDefined(api.getNodeById(copy.id)).setSharedPluginData('shared_demo', 'state', 'own')
  expect(listed()).toEqual([['pluginData']])
  control.resetOverrides()
  expect(listed()).toEqual([])
  expect(expectDefined(api.getNodeById(copy.id)).getSharedPluginData('shared_demo', 'state')).toBe(
    'inner'
  )
})

test('an instance claims only the values it changes on itself, and a reset clears them', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page)
  const pluginData = [{ pluginId: 'demo', key: 'state', value: 'same' }]
  const placed = expectDefined(graph.createInstance(component.id, page, { pluginData }))
  const instance = expectDefined(new FigmaAPI(graph).getNodeById(placed.id))
  instance.setSharedPluginData('demo', 'state', 'same')
  expect(placed.instanceOverrides.self.size).toBe(0)
  instance.setPluginData('local', 'own')
  instance.resetOverrides()
  // Figma clears what was set on the instance itself (live, 2027-01-01).
  expect(instance.getPluginData('local')).toBe('')
  expect(instance.getSharedPluginData('demo', 'state')).toBe('same')
})
