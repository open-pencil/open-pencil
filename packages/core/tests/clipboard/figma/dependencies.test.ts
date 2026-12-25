import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import {
  box,
  componentsNamed,
  disposeEditors,
  editorOf,
  layer,
  opened,
  record,
  written
} from '#core-tests/helpers/fig/missing-component'
import { uniq } from 'es-toolkit/array'

import type { Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { boundEndpoint, createConnector } from '@open-pencil/scene-graph/connectors'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'
import {
  assignOwnSlotContent,
  instanceSlotFrames,
  slotPropertyId
} from '@open-pencil/scene-graph/slots'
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

describe('an instance of a component that sits inside another instance', () => {
  const withPartBesideItsInstanceInNestedCards = () => {
    const editor = editorOf(new SceneGraph())
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = (name: string, parentId = page) =>
      graph.createNode('COMPONENT', parentId, { name }).id
    const instance = (componentId: string, parentId: string, name: string) =>
      expectDefined(graph.createInstance(componentId, parentId, { name })).id
    const main = component('Main')
    const part = component('Part', main)
    graph.createNode('RECTANGLE', part, { name: 'Plate' })
    const partPath = [part]
    const shownPart = new Map<string, string>()
    let nested = main
    for (const name of ['Card', 'Deck', 'Board']) {
      const holder = component(name)
      const inner = instance(nested, holder, `${name} content`)
      const shown = instanceLayerId(inner, partPath)
      instance(shown, holder, `${name} part`)
      instance(holder, page, `${name} use`)
      shownPart.set(name, shown)
      partPath.unshift(inner)
      nested = holder
    }
    return { editor, partIn: (name: string) => expectDefined(shownPart.get(name)) }
  }

  const pastedFrom = async (editor: Editor, ids: string[]) => {
    editor.select(ids)
    const target = editorOf(new SceneGraph())
    await target.pasteFromHTML((await editor.prepareCopy()).html)
    return target.graph
  }
  const partShownBy = (graph: SceneGraph, name: string) => {
    const shown = layer(graph, name)
    expect(graph.getChildren(shown.id).map((child) => child.name)).toEqual(['Plate'])
    return shown.componentId
  }

  for (const [holder, selected] of [
    ['Card', 'Card use'],
    ['Card', 'Deck use'],
    ['Card', 'Board use'],
    ['Deck', 'Deck use'],
    ['Deck', 'Board use'],
    ['Board', 'Board use']
  ]) {
    for (const order of ['before', 'after']) {
      test(`shows the part of ${holder} copied ${order} ${selected}`, async () => {
        const { editor, partIn } = withPartBesideItsInstanceInNestedCards()
        const ids = [partIn(holder), layer(editor.graph, selected).id]
        const graph = await pastedFrom(editor, order === 'before' ? ids : ids.toReversed())
        const copiedPart = graph
          .getChildren(graph.getPages()[0].id)
          .find(({ type }) => type === 'COMPONENT')
        expect(partShownBy(graph, `${holder} part`)).toBe(expectDefined(copiedPart).id)
      })
    }
  }

  test('shows the part when the card it sits in is copied', async () => {
    const { editor } = withPartBesideItsInstanceInNestedCards()
    const graph = await pastedFrom(editor, [layer(editor.graph, 'Card').id])
    expect(graph.getNode(expectDefined(partShownBy(graph, 'Card part')))?.name).toBe('Part')
  })

  test('shows the part when copied beside the instance that holds it', async () => {
    const { editor } = withPartBesideItsInstanceInNestedCards()
    const { graph } = editor
    const cardUse = layer(graph, 'Card use').id
    const shown = instanceLayerId(cardUse, [
      layer(graph, 'Card content').id,
      layer(graph, 'Part').id
    ])
    const use = expectDefined(graph.createInstance(shown, graph.getPages()[0].id, { name: 'Use' }))
    const pastedGraph = await pastedFrom(editor, [cardUse, use.id])
    expect(pastedGraph.getNode(expectDefined(partShownBy(pastedGraph, 'Use')))?.name).toBe('Part')
  })
})

describe('an instance copied beside one whose component holds it', () => {
  for (const names of [
    ['Slot', 'Placed card'],
    ['Placed card', 'Slot']
  ]) {
    test(`keeps its own record when copied as ${names.join(', ')}`, async () => {
      const { html, records } = await copied(await opened(cardRecords), names)
      const [onPage, inCard] = records.filter(({ name }) => name === 'Slot')
      expect(onPage.guid).not.toEqual(inCard.guid)
      expect(inCard.parentIndex?.guid).toEqual(expectDefined(record(records, 'Card').guid))
      const graph = await pasted(html)
      expect(layersIn(graph, 'Slot')).toEqual(['Glyph'])
      expect(layersIn(graph, 'Placed card')).toEqual(['Slot', 'Glyph'])
    })
  }
})

describe('the slot content of an instance copied beside one whose component holds it', () => {
  const page = (graph: SceneGraph) => graph.getPages()[0].id
  const place = (graph: SceneGraph, of: string, parentId: string, name: string) =>
    expectDefined(graph.createInstance(layer(graph, of).id, parentId, { name }))

  const createComponentWithFramedSlot = (graph: SceneGraph, name: string) => {
    const propertyId = `${name}:slot`
    const component = graph.createNode('COMPONENT', page(graph), {
      name,
      componentPropertyDefinitions: [{ id: propertyId, name, type: 'SLOT', defaultValue: '' }]
    })
    const frame = graph.createNode('FRAME', component.id, { name: `${name} frame` })
    const slot = graph.createNode('FRAME', frame.id, {
      name: `${name} slot`,
      componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
    })
    graph.createNode('RECTANGLE', slot.id, { name: `${name} default` })
  }

  const emptyOwnSlotOf = (graph: SceneGraph, instance: SceneNode): string => {
    const [slot] = instanceSlotFrames(graph, instance)
    for (const child of graph.getChildren(slot.id)) {
      graph.deleteNode(child.id)
    }
    assignOwnSlotContent(graph, instance, expectDefined(slotPropertyId(slot)))
    return slot.id
  }

  const contents: Array<{
    content: string
    fill: (graph: SceneGraph, x: SceneNode) => void
    shown: string[]
  }> = [
    {
      content: 'a layer two frames deep',
      fill: (graph, x) => {
        const outer = graph.createNode('FRAME', emptyOwnSlotOf(graph, x), { name: 'Outer' })
        const inner = graph.createNode('FRAME', outer.id, { name: 'Inner' })
        graph.createNode('RECTANGLE', inner.id, { name: 'Filled' })
      },
      shown: ['Outer', 'Inner', 'Filled']
    },
    {
      content: 'an instance showing its default content',
      fill: (graph, x) => {
        place(graph, 'Note', emptyOwnSlotOf(graph, x), 'Nested')
      },
      shown: ['Nested', 'Note frame', 'Note slot', 'Note default']
    },
    {
      content: 'an instance with a filled slot of its own',
      fill: (graph, x) => {
        const nested = place(graph, 'Note', emptyOwnSlotOf(graph, x), 'Nested')
        graph.createNode('RECTANGLE', emptyOwnSlotOf(graph, nested), { name: 'Filled' })
      },
      shown: ['Nested', 'Note frame', 'Note slot', 'Filled']
    },
    { content: 'only the default content', fill: () => undefined, shown: ['Panel default'] }
  ]

  for (const { content, fill, shown } of contents) {
    for (const names of [
      ['X', 'Holder use'],
      ['Holder use', 'X'],
      ['Wrap', 'Holder use'],
      ['Holder use', 'Wrap']
    ]) {
      test(`is written once for each with ${content}, copied as ${names.join(', ')}`, async () => {
        const editor = editorOf(new SceneGraph())
        const { graph } = editor
        createComponentWithFramedSlot(graph, 'Panel')
        createComponentWithFramedSlot(graph, 'Note')
        const holder = graph.createNode('COMPONENT', page(graph), { name: 'Holder' })
        const wrap = graph.createNode('FRAME', holder.id, { name: 'Wrap' })
        fill(graph, place(graph, 'Panel', wrap.id, 'X'))
        place(graph, 'Holder', page(graph), 'Holder use')

        const { html, records } = await copied(editor, names)
        const guids = records.map((change) => guidToString(expectDefined(change.guid)))
        expect(guids).toEqual(uniq(guids))

        const target = editorOf(new SceneGraph())
        await target.pasteFromHTML(html)
        const reopened = await opened(await written(target.graph))
        for (const { graph: saved } of [target, reopened]) {
          for (const name of names) {
            const copies = saved.getChildren(page(saved)).filter((node) => node.name === name)
            expect(copies).toHaveLength(1)
            const x = name === 'X' ? copies[0] : layer(saved, 'X', copies[0].id)
            expect(saved.flattenTree(x.id).map(({ node }) => node.name)).toEqual([
              'Panel frame',
              'Panel slot',
              ...shown
            ])
          }
        }
      })
    }
  }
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
