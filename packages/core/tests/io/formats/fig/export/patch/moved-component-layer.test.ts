import { beforeAll, describe, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { exportFigFile, parseFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'
import { populateFigInternalPages } from '#core/kiwi/fig/session/document-state'

beforeAll(initCodec)

const documentGuid = guid(0, 0)

/**
 * A `Button` component on the first page with a box and a group holding a dot, used by an instance
 * on a third page, internal or not, which hides its dot.
 */
const records = (internalOnly: boolean) =>
  [
    { guid: documentGuid, type: 'DOCUMENT' },
    {
      guid: guid(1),
      type: 'CANVAS',
      name: 'First',
      parentIndex: { guid: documentGuid, position: '!' }
    },
    {
      guid: guid(2),
      type: 'CANVAS',
      name: 'Second',
      parentIndex: { guid: documentGuid, position: '"' }
    },
    {
      guid: guid(6),
      type: 'CANVAS',
      name: 'Third',
      internalOnly,
      parentIndex: { guid: documentGuid, position: '#' }
    },
    {
      guid: guid(3),
      type: 'SYMBOL',
      name: 'Button',
      parentIndex: { guid: guid(1), position: '!' }
    },
    {
      guid: guid(4),
      type: 'RECTANGLE',
      name: 'Box',
      parentIndex: { guid: guid(3), position: '!' }
    },
    { guid: guid(11), type: 'FRAME', name: 'Group', parentIndex: { guid: guid(3), position: '"' } },
    {
      guid: guid(12),
      type: 'RECTANGLE',
      name: 'Dot',
      parentIndex: { guid: guid(11), position: '!' }
    },
    {
      guid: guid(7),
      type: 'INSTANCE',
      parentIndex: { guid: guid(6), position: '!' },
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(11), guid(12)] }, visible: false }]
      }
    }
  ] as NodeChange[]

function layersUnder(graph: SceneGraph, id: string): SceneNode[] {
  return graph.getChildren(id).flatMap((node) => [node, ...layersUnder(graph, node.id)])
}

const namesUnder = (graph: SceneGraph, id: string | undefined) =>
  id === undefined ? [] : layersUnder(graph, id).map((node) => node.name)

const layerNamed = (graph: SceneGraph, name: string) =>
  [...graph.nodes.values()].find((node) => node.name === name)

const pageNamed = (graph: SceneGraph, name: string) =>
  graph.getPages(true).find((page) => page.name === name)

/**
 * The layers of the second page, the component, and its instance, and the instance's hidden ones,
 * as a reopened save has them.
 */
async function reopenedLayers(graph: SceneGraph) {
  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer, {
    populate: 'all'
  })
  populateFigInternalPages(reopened)
  const instance = [...reopened.nodes.values()].find((node) => node.type === 'INSTANCE')
  return {
    second: namesUnder(reopened, pageNamed(reopened, 'Second')?.id),
    component: namesUnder(reopened, layerNamed(reopened, 'Button')?.id),
    instance: namesUnder(reopened, instance?.id),
    hidden: layersUnder(reopened, instance?.id ?? '')
      .filter((node) => !node.visible)
      .map((node) => node.name)
  }
}

describe.each([
  ['patched', false],
  ['whole', true]
])('a %s save', (_, whole) => {
  describe.each([
    ['an internal', true],
    ['a regular', false]
  ])('after a component lost a layer and was deleted, used on %s page', (__, internal) => {
    test.each([
      ['moved the group', 'Group', true, ['Group', 'Dot']],
      ['moved the box', 'Box', true, ['Box']],
      ['deleted the group', 'Group', false, []],
      ['deleted the box', 'Box', false, []]
    ])('keeps every layer when the user %s', async (___, name, moved, second) => {
      const graph = await parseFigFile(archiveOfRecords(records(internal)), {
        populate: 'first-page'
      })
      const secondPage = pageNamed(graph, 'Second')
      const button = layerNamed(graph, 'Button')
      const layer = button && layersUnder(graph, button.id).find((node) => node.name === name)
      if (!secondPage || !button || !layer) throw new Error('Missing a layer of the fixture')
      populateFigPage(graph, secondPage.id)
      if (moved) graph.reparentNode(layer.id, secondPage.id)
      else graph.deleteNode(layer.id)
      graph.deleteNode(button.id)
      const third = pageNamed(graph, 'Third')
      if (third && !internal) populateFigPage(graph, third.id)
      if (whole) releaseFigArchive(graph)

      const all = ['Box', 'Group', 'Dot']
      const expected = { second, component: all, instance: all, hidden: ['Dot'] }
      expect(await reopenedLayers(graph)).toEqual(expected)
      expect(await reopenedLayers(graph)).toEqual(expected)
    })
  })
})

type NestedUse = 'directly' | 'by a swap property' | 'by a swap property default'

/** Overrides hiding the dot and fading the group, under the path to a `Button` copy. */
const overridesThrough = (...path: number[]) => [
  { guidPath: { guids: [...path, 11, 12].map((id) => guid(id)) }, visible: false },
  { guidPath: { guids: [...path, 11].map((id) => guid(id)) }, opacity: 0.5 }
]

/**
 * The `Button` component on the first page, used with overrides by a `Loose` instance on the
 * fourth page, and through a `Card` component on the fifth page by a `Card use` instance on the
 * sixth, which nests `Button` directly or swaps `Icon` for it by a property.
 */
function unloadedUseRecords(nested: NestedUse): NodeChange[] {
  const page = (id: number, name: string, position: string, internalOnly = false) => ({
    guid: guid(id),
    type: 'CANVAS',
    name,
    internalOnly,
    parentIndex: { guid: documentGuid, position }
  })
  const swapped = nested !== 'directly'
  return [
    ...records(true).filter((record) => record.type !== 'INSTANCE'),
    page(19, 'Fourth', '$'),
    page(29, 'Fifth', '%'),
    page(32, 'Sixth', '&'),
    {
      guid: guid(20),
      type: 'INSTANCE',
      name: 'Loose',
      parentIndex: { guid: guid(19), position: '!' },
      symbolData: { symbolID: guid(3), symbolOverrides: overridesThrough() }
    },
    {
      guid: guid(40),
      type: 'SYMBOL',
      name: 'Icon',
      parentIndex: { guid: guid(29), position: '"' }
    },
    {
      guid: guid(30),
      type: 'SYMBOL',
      name: 'Card',
      parentIndex: { guid: guid(29), position: '!' },
      ...(swapped && {
        componentPropDefs: [
          {
            id: guid(41),
            name: 'Icon',
            type: 'INSTANCE_SWAP',
            initialValue: { guidValue: nested === 'by a swap property' ? guid(40) : guid(3) }
          }
        ]
      })
    },
    {
      guid: guid(31),
      type: 'INSTANCE',
      name: 'Nested',
      parentIndex: { guid: guid(30), position: '!' },
      symbolData: { symbolID: swapped ? guid(40) : guid(3) },
      ...(swapped && {
        parameterConsumptionMap: {
          entries: [
            {
              variableField: 'OVERRIDDEN_SYMBOL_ID',
              variableData: {
                value: { propRefValue: { defId: guid(41) } },
                dataType: 'PROP_REF',
                resolvedDataType: 'SYMBOL_ID'
              }
            }
          ]
        }
      })
    },
    {
      guid: guid(33),
      type: 'INSTANCE',
      name: 'Card use',
      parentIndex: { guid: guid(32), position: '!' },
      symbolData: { symbolID: guid(30), symbolOverrides: overridesThrough(31) },
      ...(nested === 'by a swap property' && {
        componentPropAssignments: [{ defID: guid(41), value: { guidValue: guid(3) } }]
      })
    }
  ] as NodeChange[]
}

/** Each record's GUID and parent in a saved file, in order. */
const savedRecords = (bytes: Uint8Array) =>
  parseFigBuffer(bytes.slice().buffer).nodeChanges.map((record) => [
    record.guid ? guidToString(record.guid) : '',
    record.parentIndex ? guidToString(record.parentIndex.guid) : ''
  ])

/** The layers under an instance, by name, with what its overrides change. */
function shownLayers(graph: SceneGraph, name: string) {
  const instance = layerNamed(graph, name)
  return layersUnder(graph, instance?.id ?? '').map(
    (node) => `${node.name}${node.visible ? '' : ' hidden'}${node.opacity < 1 ? ' faded' : ''}`
  )
}

describe.each<NestedUse>(['directly', 'by a swap property', 'by a swap property default'])(
  'a patched save after a component lost a group and was deleted, nested %s',
  (nested) => {
    test('keeps the overrides of instances on pages nobody opened, and saves the same twice', async () => {
      const graph = await parseFigFile(archiveOfRecords(unloadedUseRecords(nested)), {
        populate: 'first-page'
      })
      const secondPage = pageNamed(graph, 'Second')
      const button = layerNamed(graph, 'Button')
      const group = button && layersUnder(graph, button.id).find((node) => node.name === 'Group')
      if (!secondPage || !button || !group) throw new Error('Missing a layer of the fixture')
      populateFigPage(graph, secondPage.id)
      graph.reparentNode(group.id, secondPage.id)
      graph.deleteNode(button.id)

      const first = await exportFigFile(graph)
      const second = await exportFigFile(graph)
      const saved = savedRecords(second)
      expect(saved).toEqual(savedRecords(first))
      expect(new Set(saved.map(([id]) => id)).size).toBe(saved.length)
      const reopened = await parseFigFile(second.slice().buffer, { populate: 'all' })
      populateFigInternalPages(reopened)
      const shown = ['Box', 'Group faded', 'Dot hidden']
      expect({
        second: namesUnder(reopened, pageNamed(reopened, 'Second')?.id),
        loose: shownLayers(reopened, 'Loose'),
        // The nested copy, named after the component it shows, then that component's layers.
        cardUse: shownLayers(reopened, 'Card use').slice(1)
      }).toEqual({ second: ['Group', 'Dot'], loose: shown, cardUse: shown })
    })
  }
)
