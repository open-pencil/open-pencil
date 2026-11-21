import { beforeAll, describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { createEditor } from '@open-pencil/core'
import {
  exportFigFile,
  isFigPagePending,
  parseFigFile,
  populateFigPage
} from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { hasInstanceOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})

async function themedFile(populate: 'all' | 'first-page') {
  const source = new SceneGraph()
  source.addCollection({
    id: 'theme',
    name: 'Theme',
    modes: [
      { modeId: 'light', name: 'Light' },
      { modeId: 'dim', name: 'Dim' },
      { modeId: 'dark', name: 'Dark' },
      { modeId: 'spare', name: 'Spare' }
    ],
    defaultModeId: 'light',
    variableIds: []
  })
  const second = source.addPage('Second')
  source.createNode('FRAME', second.id, { name: 'Dark card', variableModes: { theme: 'dark' } })
  const first = expectDefined(source.getPages()[0])
  const component = source.createNode('COMPONENT', first.id, {
    name: 'Card',
    variableModes: { theme: 'dim' }
  })
  const instance = expectDefined(source.createInstance(component.id, second.id))
  source.updateNode(instance.id, { name: 'Dark instance', variableModes: { theme: 'dark' } })
  recordInstanceOverride(source, instance.id, ['variableModes'])
  const third = source.addPage('Third')
  source.createNode('FRAME', third.id, { name: 'Plain card' })
  addNestedInstanceClaimingDarkOnOuter(source, first.id, source.addPage('Nested').id)
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer, { populate })
  const collection = expectDefined(
    [...graph.variableCollections.values()].find((entry) => entry.name === 'Theme')
  )
  const dark = expectDefined(collection.modes.find((mode) => mode.name === 'Dark'))
  const dim = expectDefined(collection.modes.find((mode) => mode.name === 'Dim'))
  const spare = expectDefined(collection.modes.find((mode) => mode.name === 'Spare'))
  const [, page, plainPage, nestedPage] = graph.getPages()
  return {
    graph,
    collectionId: collection.id,
    dimId: dim.modeId,
    darkId: dark.modeId,
    spareId: spare.modeId,
    pageId: expectDefined(page).id,
    plainPageId: expectDefined(plainPage).id,
    nestedPageId: expectDefined(nestedPage).id
  }
}

function addNestedInstanceClaimingDarkOnOuter(
  source: SceneGraph,
  componentPageId: string,
  pageId: string
) {
  const inner = source.createNode('COMPONENT', componentPageId, { name: 'Inner' })
  source.createNode('FRAME', inner.id, { name: 'Inner layer', variableModes: { theme: 'dim' } })
  const outer = source.createNode('COMPONENT', componentPageId, { name: 'Outer' })
  expectDefined(source.createInstance(inner.id, outer.id))
  const instance = expectDefined(source.createInstance(outer.id, pageId))
  source.updateNode(instance.id, { name: 'Outer instance' })
  const layer = deepLayer(source)
  source.updateNode(layer.id, { variableModes: { theme: 'dark' } })
  setInstanceOverride(instance.instanceOverrides, instance.id, layer.id, 'variableModes')
}

function deepLayer(graph: SceneGraph) {
  const nested = expectDefined(graph.getChildren(named(graph, 'Outer instance').id)[0])
  return expectDefined(graph.getChildren(nested.id)[0])
}

function modeName(graph: SceneGraph, layer: SceneNode) {
  const theme = expectDefined(
    [...graph.variableCollections.values()].find((entry) => entry.name === 'Theme')
  )
  const mode = graph.getNodeVariableModeId(layer.id, theme.id)
  return theme.modes.find((entry) => entry.modeId === mode)?.name
}

function named(graph: SceneGraph, name: string) {
  return expectDefined([...graph.getAllNodes()].find((node) => node.name === name))
}

function darkCard(graph: SceneGraph) {
  return named(graph, 'Dark card')
}

function savedModeMap(bytes: Uint8Array) {
  const record = parseFigBuffer(bytes.slice().buffer).nodeChanges.find(
    (node) => node.name === 'Dark card'
  )
  return record?.variableModeBySetMap
}

const savedModeMapSchema = v.object({
  entries: v.array(
    v.object({ variableModeID: v.object({ sessionID: v.number(), localID: v.number() }) })
  )
})

function savedModeIds(record: NodeChange): string[] {
  return [record, ...symbolOverridesOf(record)].flatMap((entry) => {
    const parsed = v.safeParse(savedModeMapSchema, entry.variableModeBySetMap)
    return parsed.success
      ? parsed.output.entries.map((mode) => guidToString(mode.variableModeID))
      : []
  })
}

describe('a removed mode', () => {
  test('is not written back for a loaded layer that was set to it', async () => {
    const { graph, collectionId, darkId } = await themedFile('all')

    graph.removeMode(collectionId, darkId)

    expect(savedModeMap(await exportFigFile(graph))).toBeUndefined()
  })
})

describe('a mode removed before its page loads', () => {
  test('is not set on the layers the page loads afterwards', async () => {
    const { graph, collectionId, darkId, pageId } = await themedFile('first-page')
    expect(graph.getChildren(pageId)).toHaveLength(0)

    graph.removeMode(collectionId, darkId)
    populateFigPage(graph, pageId)

    expect(darkCard(graph).variableModes).toEqual({})
  })

  test('puts an instance the page loads back on its component mode and drops its claim', async () => {
    const { graph, collectionId, dimId, darkId, pageId } = await themedFile('first-page')

    graph.removeMode(collectionId, darkId)
    populateFigPage(graph, pageId)

    const instance = named(graph, 'Dark instance')
    expect(instance.variableModes).toEqual({ [collectionId]: dimId })
    expect(hasInstanceOverride(graph, instance.id, 'variableModes')).toBe(false)
  })

  test('is not written back by a save that reads the page from the file', async () => {
    const { graph, collectionId, darkId } = await themedFile('first-page')

    graph.removeMode(collectionId, darkId)

    expect(savedModeMap(await exportFigFile(graph))).toBeUndefined()
  })

  test('a save that reads the page writes the instance following its component mode', async () => {
    const { graph, collectionId, darkId } = await themedFile('first-page')

    graph.removeMode(collectionId, darkId)
    const records = parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges

    const instance = expectDefined(records.find((record) => record.name === 'Dark instance'))
    expect(savedModeIds(instance)).toEqual([])
    expect(records.flatMap(savedModeIds)).not.toContain(darkId)
  })

  test('a save loads only the pages that use it and patches the rest as saved', async () => {
    const { graph, collectionId, darkId, pageId, plainPageId, nestedPageId } =
      await themedFile('first-page')

    graph.removeMode(collectionId, darkId)
    const bytes = await exportFigFile(graph)

    expect(isFigPagePending(graph, pageId)).toBe(false)
    expect(isFigPagePending(graph, nestedPageId)).toBe(false)
    expect(isFigPagePending(graph, plainPageId)).toBe(true)
    expect(savedModeMap(bytes)).toBeUndefined()
    const reopened = await parseFigFile(bytes.slice().buffer, { populate: 'all' })
    expect(modeName(reopened, deepLayer(reopened))).toBe('Dim')
  })

  test('a save after removing a mode no unloaded page uses loads nothing', async () => {
    const { graph, collectionId, spareId, pageId, plainPageId } = await themedFile('first-page')

    graph.removeMode(collectionId, spareId)
    await exportFigFile(graph)

    expect(isFigPagePending(graph, pageId)).toBe(true)
    expect(isFigPagePending(graph, plainPageId)).toBe(true)
  })
})

describe('undoing a redone mode removal', () => {
  async function removedDark() {
    const file = await themedFile('first-page')
    const editor = createEditor({ graph: file.graph })
    const themed = () => ({
      card: modeName(file.graph, darkCard(file.graph)),
      instance: modeName(file.graph, named(file.graph, 'Dark instance')),
      overridden: hasInstanceOverride(
        file.graph,
        named(file.graph, 'Dark instance').id,
        'variableModes'
      )
    })
    return { ...file, editor, themed }
  }
  const asSaved = { card: 'Dark', instance: 'Dark', overridden: true }

  test('brings the mode back on layers loaded between the undo and the redo', async () => {
    const { graph, editor, collectionId, darkId, pageId, themed } = await removedDark()

    editor.removeMode(collectionId, darkId)
    editor.undo.undo()
    populateFigPage(graph, pageId)
    editor.undo.redo()
    expect(themed()).toEqual({ card: 'Light', instance: 'Dim', overridden: false })
    editor.undo.undo()

    expect(themed()).toEqual(asSaved)
  })
})

describe('layers a removal released as their page loaded', () => {
  function savedThemes(bytes: Uint8Array) {
    const records = parseFigBuffer(bytes.slice().buffer).nodeChanges
    const byName = (name: string) =>
      savedModeIds(expectDefined(records.find((record) => record.name === name)))
    return { card: byName('Dark card'), instance: byName('Dark instance') }
  }

  test('are saved as the editor shows them after the removal is undone', async () => {
    const { graph, collectionId, darkId, pageId } = await themedFile('first-page')
    const editor = createEditor({ graph })

    editor.removeMode(collectionId, darkId)
    populateFigPage(graph, pageId)
    editor.undo.undo()

    expect(savedThemes(await exportFigFile(graph))).toEqual({ card: [], instance: [] })
  })

  test('are saved as the editor shows them when edited after the removal is undone', async () => {
    const { graph, collectionId, darkId, pageId } = await themedFile('first-page')
    const editor = createEditor({ graph })

    editor.removeMode(collectionId, darkId)
    populateFigPage(graph, pageId)
    editor.undo.undo()
    graph.updateNode(darkCard(graph).id, { opacity: 0.5 })

    expect(savedThemes(await exportFigFile(graph)).card).toEqual([])
  })

  test('are saved as the editor shows them by a save after the undo of a saved removal', async () => {
    const { graph, collectionId, darkId } = await themedFile('first-page')
    const editor = createEditor({ graph })

    editor.removeMode(collectionId, darkId)
    await exportFigFile(graph)
    editor.undo.undo()

    expect(savedThemes(await exportFigFile(graph))).toEqual({ card: [], instance: [] })
  })
})
