import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import {
  box,
  componentsNamed,
  disposeEditors,
  editorOf,
  layer,
  opened,
  record
} from '#core-tests/helpers/fig/missing-component'

import type { Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { boundEndpoint, createConnector } from '@open-pencil/scene-graph/connectors'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf, pageRecords } from '@open-pencil/test-support/fig/page'

beforeAll(initCodec)
afterEach(disposeEditors)

const SLOT = guid(21)
const LIBRARY_CARD = guid(5, 99)
const LIBRARY_ICON = guid(1, 99)

/** A card with an Icon in it and two instances of it, one of a library's card the file lacks. */
const cardRecords = [
  ...pageRecords(),
  { guid: guid(10), type: 'SYMBOL', name: 'Icon', ...box(16, 16), ...childOf(1, '!') },
  { guid: guid(11), type: 'RECTANGLE', name: 'Glyph', ...box(16, 16), ...childOf(10, '!') },
  { guid: guid(12), type: 'SYMBOL', name: 'Star', ...box(16, 16), ...childOf(1, '"') },
  { guid: guid(13), type: 'ELLIPSE', name: 'Dot', ...box(16, 16), ...childOf(12, '!') },
  { guid: guid(20), type: 'SYMBOL', name: 'Card', ...box(40, 40), ...childOf(1, '#') },
  {
    guid: SLOT,
    type: 'INSTANCE',
    name: 'Slot',
    symbolData: { symbolID: guid(10) },
    ...box(16, 16),
    ...childOf(20, '!')
  },
  {
    guid: guid(30),
    type: 'INSTANCE',
    name: 'Placed card',
    symbolData: { symbolID: guid(20) },
    ...box(40, 40),
    ...childOf(1, '$')
  },
  {
    guid: guid(31),
    type: 'INSTANCE',
    name: 'Library card',
    symbolData: {
      symbolID: LIBRARY_CARD,
      symbolOverrides: [{ guidPath: { guids: [SLOT] }, overriddenSymbolID: LIBRARY_ICON }]
    },
    ...box(40, 40),
    ...childOf(1, '%')
  }
] as NodeChange[]

const recordsIn = async (html: string) => expectDefined(await parseFigmaClipboard(html)).nodes

async function copied(editor: Editor, names: string[]) {
  editor.select(names.map((name) => layer(editor.graph, name).id))
  const { html } = await editor.prepareCopy()
  return { html, records: await recordsIn(html) }
}

async function pasted(html: string): Promise<SceneGraph> {
  const target = editorOf(new SceneGraph())
  expect(await target.pasteFromHTML(html)).toEqual([])
  return target.graph
}

const layersIn = (graph: SceneGraph, name: string) =>
  graph.flattenTree(layer(graph, name).id).map(({ node }) => node.name)

describe('a component copied beside an instance of a card that uses it', () => {
  for (const names of [
    ['Icon', 'Placed card'],
    ['Placed card', 'Icon']
  ]) {
    test(`is the one the card's instance names when copied as ${names.join(', ')}`, async () => {
      const { html, records } = await copied(await opened(cardRecords), names)
      expect(componentsNamed(records, 'Slot')).toEqual([record(records, 'Icon').guid])
      const graph = await pasted(html)
      expect(layersIn(graph, 'Placed card')).toEqual(['Slot', 'Glyph'])
      expect(layer(graph, 'Slot').componentId).toBe(layer(graph, 'Icon').id)
    })
  }

  const withIconsInSet = async () => {
    const { graph } = await opened(cardRecords)
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Icons' })
    for (const name of ['Icon', 'Star']) {
      graph.reparentNode(layer(graph, name).id, set.id)
    }
    return graph
  }

  test('stays apart from its copy in the set the card brings for a variant', async () => {
    const graph = await withIconsInSet()
    const connector = createConnector(graph, graph.getPages()[0].id, {
      start: boundEndpoint(layer(graph, 'Icon').id),
      end: boundEndpoint(layer(graph, 'Star').id)
    })
    graph.updateNode(connector.id, { name: 'Joined' })
    const layers = ['Icon', 'Joined', 'Placed card'].map((name) => layer(graph, name))
    const html = expectDefined(await buildFigmaClipboardHTML(layers, graph))
    const records = await recordsIn(html)
    const set = record(records, 'Icons')
    const [onPage, inSet] = records.filter(({ name }) => name === 'Icon')
    expect(inSet.parentIndex?.guid).toEqual(expectDefined(set.guid))
    expect(componentsNamed(records, 'Slot')).toEqual([inSet.guid])
    expect(record(records, 'Joined').connectorStart).toMatchObject({ endpointNodeID: onPage.guid })
    expect(layersIn(await pasted(html), 'Placed card')).toEqual(['Slot', 'Glyph'])
  })
})

describe('a swap an instance keeps from the component its file lacks', () => {
  const showingTheFilesCard = async () => {
    const editor = await opened(cardRecords)
    const { graph } = editor
    graph.swapInstanceComponent(layer(graph, 'Library card').id, layer(graph, 'Card').id, {
      keepName: true
    })
    return editor
  }

  test('is not copied once the instance shows another component', async () => {
    const { html, records } = await copied(await showingTheFilesCard(), ['Library card'])
    const swaps = symbolOverridesOf(record(records, 'Library card'))
    expect(swaps.filter(({ overriddenSymbolID }) => overriddenSymbolID)).toEqual([])
    expect(layersIn(await pasted(html), 'Library card')).toEqual(['Slot', 'Glyph'])
  })
})
