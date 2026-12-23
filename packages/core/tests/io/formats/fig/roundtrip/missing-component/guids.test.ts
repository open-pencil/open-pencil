import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { archiveOfRecords, open } from '#core-tests/helpers/fig/archive'
import {
  box,
  componentsNamed,
  disposeEditors,
  editorOf,
  layer,
  LIBRARY_ICON,
  opened,
  pasteInto,
  record,
  written
} from '#core-tests/helpers/fig/missing-component'

import type { Editor } from '@open-pencil/core'
import { exportFigFile, populateAllFigPages } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf, pageRecords } from '@open-pencil/test-support/fig/page'

beforeAll(initCodec)
afterEach(disposeEditors)

describe('the GUID of a missing component', () => {
  const namesHolding = (changes: readonly NodeChange[], component: GUID) =>
    changes
      .filter((change) => change.guid && guidToString(change.guid) === guidToString(component))
      .map(({ name }) => name)

  const newRecords: Array<[string, GUID, GUID]> = [
    ['steps over the next one a save would mint', guid(11, 0), guid(12, 0)],
    ['stays below the last one a save may mint', guid(0x7fffffff), guid(11, 0)]
  ]
  for (const [outcome, component, minted] of newRecords) {
    test(`a new record ${outcome}`, async () => {
      const { graph } = await opened([
        ...pageRecords(),
        {
          guid: guid(10),
          type: 'INSTANCE',
          name: 'Icon',
          symbolData: { symbolID: component },
          ...box(16, 16),
          ...childOf(1, '!')
        }
      ] as NodeChange[])
      graph.createCollection('Colors')
      const saved = await written(graph)
      expect(record(saved, 'Internal Only Canvas').guid).toEqual(minted)
      expect(record(saved, 'Icon').symbolData?.symbolID).toEqual(component)
    })
  }

  const withSecondPageRecord = async () =>
    open(
      new Uint8Array(
        archiveOfRecords([
          ...pageRecords(),
          { guid: guid(2), type: 'CANVAS', name: 'Second page', ...childOf(0, '"') },
          {
            guid: LIBRARY_ICON,
            type: 'RECTANGLE',
            name: 'Unrelated',
            ...box(9, 9),
            ...childOf(2, '!')
          }
        ] as NodeChange[])
      )
    )

  test('names no unrelated layer of a page not yet loaded where the instance is pasted', async () => {
    const graph = await withSecondPageRecord()
    const target = editorOf(graph)
    expect(graph.getNode(guidToString(LIBRARY_ICON))).toBeUndefined()
    await pasteInto(target, await opened(), 'Page icon')
    const saved = parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges
    expect(namesHolding(saved, LIBRARY_ICON)).toEqual(['Unrelated'])
    expect(componentsNamed(saved, 'Page icon')).toEqual([undefined])
    expect(layer((await opened(saved)).graph, 'Page icon').componentId).toBeNull()
  })

  test('is free again once the layer holding it is deleted', async () => {
    const graph = await withSecondPageRecord()
    populateAllFigPages(graph)
    graph.deleteNode(layer(graph, 'Unrelated').id)
    await pasteInto(editorOf(graph), await opened(), 'Page icon')
    const saved = parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges
    expect(namesHolding(saved, LIBRARY_ICON)).toEqual([])
    expect(componentsNamed(saved, 'Page icon')).toEqual([LIBRARY_ICON])
  })

  test('names no record read into a layer under another ID', async () => {
    const graph = await withSecondPageRecord()
    const holder = graph.createNodeWithId(
      guidToString(LIBRARY_ICON),
      'RECTANGLE',
      graph.getPages()[0].id
    )
    populateAllFigPages(graph)
    graph.deleteNode(holder.id)
    expect(layer(graph, 'Unrelated').id).not.toBe(guidToString(LIBRARY_ICON))
    await pasteInto(editorOf(graph), await opened(), 'Page icon')
    const saved = await written(graph)
    expect(namesHolding(saved, LIBRARY_ICON)).toEqual(['Unrelated'])
    expect(componentsNamed(saved, 'Page icon')).toEqual([undefined])
  })

  const withInternalPage = [
    ...pageRecords(),
    { guid: guid(2), type: 'CANVAS', name: 'Internal', internalOnly: true, ...childOf(0, '"') }
  ]
  const card = { guid: guid(20), type: 'FRAME', name: 'Card', ...box(9, 9), ...childOf(1, '!') }

  const wholeSaveWithAnimatedCard = async ({ graph }: Editor) => {
    graph.updateNode(layer(graph, 'Card').id, {
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            { time: 0, value: { type: 'FLOAT', value: 0 }, easing: { easing: 'HOLD' } },
            { time: 1, value: { type: 'FLOAT', value: 1 }, easing: { easing: 'HOLD' } }
          ]
        }
      }
    })
    return parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges
  }

  test('names no variable of a type the document does not read', async () => {
    const value = { paintValue: { type: 'SOLID' } }
    const paint = {
      variableResolvedType: 'PAINT',
      variableDataValues: { entries: [{ modeID: guid(61), variableData: { value } }] }
    } as Partial<NodeChange>
    const target = await opened([
      ...withInternalPage,
      card,
      {
        guid: guid(60),
        type: 'VARIABLE_SET',
        name: 'Paints',
        variableSetModes: [{ id: guid(61), name: 'Mode', sortPosition: '!' }],
        ...childOf(2, '!')
      },
      {
        guid: LIBRARY_ICON,
        type: 'VARIABLE',
        name: 'Unread paint',
        variableSetID: { guid: guid(60) },
        ...paint,
        ...childOf(2, '"')
      }
    ] as NodeChange[])
    expect(target.graph.variables.size).toBe(0)
    await pasteInto(target, await opened(), 'Page icon')
    const saved = await wholeSaveWithAnimatedCard(target)
    expect(namesHolding(saved, LIBRARY_ICON)).toEqual(['Unread paint'])
    expect(componentsNamed(saved, 'Page icon')).toEqual([undefined])
  })

  test('names no slot content a full save keeps where the instance is pasted', async () => {
    const assigned = [
      { defID: guid(9, 99), varValue: { value: { slotContentIdValue: { guid: LIBRARY_ICON } } } }
    ]
    const target = await opened([
      ...withInternalPage,
      {
        guid: LIBRARY_ICON,
        type: 'FRAME',
        name: 'Slot content',
        isSlotContent: true,
        ...box(9, 9),
        ...childOf(2, '!')
      },
      {
        ...card,
        type: 'INSTANCE',
        symbolData: { symbolID: guid(50, 99) },
        componentPropAssignments: assigned
      }
    ] as NodeChange[])
    await pasteInto(target, await opened(), 'Page icon')
    const saved = await wholeSaveWithAnimatedCard(target)
    expect(namesHolding(saved, LIBRARY_ICON)).toEqual(['Slot content'])
    expect(componentsNamed(saved, 'Page icon')).toEqual([undefined])
  })
})
