import { beforeAll, expect, test } from 'bun:test'

import { archiveOfRecords, open } from '#core-tests/helpers/fig/archive'
import { recordsOf } from '#core-tests/helpers/fig/patch'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { readStreamBytes } from '@open-pencil/fig'
import { EMPTY_EXPORT_RUNTIME } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import { writePatchedFigFile } from '#core/io/formats/fig/export/patch'
import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

beforeAll(async () => {
  await initCodec()
})

const red = { r: 1, g: 0, b: 0, a: 1 }
const blue = { r: 0, g: 0, b: 1, a: 0.5 }
const green = { r: 0, g: 1, b: 0, a: 1 }
const theme = { guid: guid(11) }
const mode = (id: number) => ({ entries: [{ variableSetID: theme, variableModeID: guid(id) }] })
const unresolved = {
  entries: [{ variableSetID: { assetRef: { key: 'missing' } }, variableModeID: guid(16) }]
}

function fixture(owner: 'layer' | 'frame', linked: boolean, inherit = false, mixed = false) {
  const child = (parent: number, position: string) => ({ guid: guid(parent), position })
  const colorVar = {
    dataType: 'ALIAS',
    resolvedDataType: 'COLOR',
    value: { alias: { guid: guid(12) } }
  }
  const paint = { type: 'SOLID', color: red, opacity: 1, visible: true, colorVar } as const
  const cached = { ...paint, color: { ...blue, a: 1 }, opacity: blue.a }
  const style = linked ? { guid: guid(9) } : undefined
  const inheritedMode = inherit ? mode(15) : undefined
  const frameMode = owner === 'frame' ? mode(14) : inheritedMode
  const records: NodeChange[] = [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: child(0, 'a') },
    {
      guid: guid(4),
      type: 'FRAME',
      parentIndex: child(1, 'a'),
      variableModeBySetMap: mixed
        ? { entries: [...mode(14).entries, ...unresolved.entries] }
        : frameMode
    },
    {
      guid: guid(5),
      type: 'RECTANGLE',
      parentIndex: child(4, 'a'),
      variableModeBySetMap: owner === 'layer' ? mode(14) : undefined,
      fillPaints: [cached],
      strokePaints: [cached],
      strokeWeight: 3,
      styleIdForFill: style,
      styleIdForStrokeFill: style
    },
    { guid: guid(6), type: 'FRAME', parentIndex: child(1, 'b'), variableModeBySetMap: unresolved },
    {
      guid: guid(9),
      type: 'RECTANGLE',
      parentIndex: child(1, 'c'),
      styleType: 'FILL',
      fillPaints: [paint]
    },
    {
      guid: guid(11),
      type: 'VARIABLE_SET',
      name: 'Theme',
      variableSetModes: [
        { id: guid(13), name: 'Light' },
        { id: guid(14), name: 'Dark' },
        { id: guid(15), name: 'Accent' }
      ]
    },
    {
      guid: guid(12),
      type: 'VARIABLE',
      variableResolvedType: 'COLOR',
      variableSetID: theme,
      variableDataValues: {
        entries: [red, blue, green].map((colorValue, index) => ({
          modeID: guid(13 + index),
          variableData: { dataType: 'COLOR', value: { colorValue } }
        }))
      }
    }
  ]
  return new Uint8Array(archiveOfRecords(records))
}

function expectPaints(graph: SceneGraph, color: Color, linked: boolean) {
  const layer = expectDefined(graph.getNode('1:5'))
  const expected = { color: { ...color, a: 1 }, opacity: color.a }
  expect(layer.fills[0]).toMatchObject(expected)
  expect(layer.strokes[0]).toMatchObject({ ...expected, weight: 3 })
  expect(layer.boundVariables['fills/0/color']).toBe('1:12')
  expect(layer.boundVariables['strokes/0/color']).toBe('1:12')
  expect(layer.fillStyleId).toBe(linked ? '1:9' : null)
  expect(layer.strokeStyleId).toBe(linked ? '1:9' : null)
}

async function save(graph: SceneGraph, path: 'patch' | 'full') {
  if (path === 'patch') {
    const stream = await writePatchedFigFile(graph, EMPTY_EXPORT_RUNTIME)
    return readStreamBytes(expectDefined(stream, 'archive patch'))
  }
  releaseFigArchive(graph)
  return exportFigFile(graph)
}

test('clearing an absent collection leaves the original archive intact', async () => {
  const bytes = fixture('layer', true)
  const graph = await open(bytes)
  expect(await exportFigFile(graph)).toEqual(bytes)
  const layer = new FigmaAPI(graph).wrapNode('1:5')
  layer.clearExplicitVariableModeForCollection('1:99')
  expect(layer.explicitVariableModes).toEqual({ '1:11': '1:14' })
  expect(graph.variableCollections.has('1:99')).toBe(false)
  expect(await exportFigFile(graph)).toEqual(bytes)
})

for (const path of ['patch', 'full'] as const) {
  test(`${path}: editing a page mode keeps its external collection`, async () => {
    const bytes = archiveOfRecords([
      { guid: guid(0), type: 'DOCUMENT' },
      {
        guid: guid(1),
        type: 'CANVAS',
        parentIndex: { guid: guid(0), position: 'a' },
        variableModeBySetMap: { entries: [...mode(14).entries, ...unresolved.entries] }
      },
      {
        guid: guid(11),
        type: 'VARIABLE_SET',
        name: 'Theme',
        variableSetModes: [
          { id: guid(13), name: 'Light' },
          { id: guid(14), name: 'Dark' }
        ]
      }
    ])
    const graph = await open(new Uint8Array(bytes))
    const page = new FigmaAPI(graph).wrapNode('1:1')
    expect(page.explicitVariableModes).toEqual({ '1:11': '1:14' })
    page.setExplicitVariableModeForCollection('1:11', '1:13')
    const saved = await save(graph, path)
    expect(recordsOf(saved).get('1:1')?.variableModeBySetMap).toEqual({
      entries: [...mode(13).entries, ...unresolved.entries]
    })
    expect((await open(saved)).getNode('1:1')?.variableModes).toEqual({ '1:11': '1:13' })
  })

  for (const [action, color] of [
    ['clear', red],
    ['change', green],
    ['keep', blue]
  ] as const) {
    test(`${path}: ${action} a local mode without losing an external mode on the same frame`, async () => {
      let graph = await open(fixture('frame', false, false, true))
      const frame = new FigmaAPI(graph).wrapNode('1:4')
      expect(frame.explicitVariableModes).toEqual({ '1:11': '1:14' })
      if (action === 'clear') frame.clearExplicitVariableModeForCollection('1:11')
      if (action === 'change') frame.setExplicitVariableModeForCollection('1:11', '1:15')
      const expected = action === 'clear' ? [] : mode(action === 'change' ? 15 : 14).entries
      for (const opacity of [0.75, 0.5]) {
        graph.updateNode('1:4', { opacity })
        const bytes = await save(graph, path)
        expect(recordsOf(bytes).get('1:4')?.variableModeBySetMap).toEqual({
          entries: [...expected, ...unresolved.entries]
        })
        graph = await open(bytes)
        expectPaints(graph, color, false)
      }
    })
  }

  for (const [owner, linked, inherit] of [
    ['layer', true, false],
    ['layer', false, false],
    ['frame', true, false],
    ['frame', false, false],
    ['layer', true, true]
  ] as const) {
    const target = owner === 'layer' ? '1:5' : '1:4'
    const label = `${path}: clearing the ${owner} mode ${linked ? 'with' : 'without'} a style`
    test(`${label} restores the ${inherit ? 'inherited' : 'default'} mode twice`, async () => {
      let graph = await open(fixture(owner, linked, inherit))
      const scope = new FigmaAPI(graph).wrapNode(target)
      expect(scope.explicitVariableModes).toEqual({ '1:11': '1:14' })
      expectPaints(graph, blue, linked)
      scope.clearExplicitVariableModeForCollection('1:11')
      expect(scope.explicitVariableModes).toEqual({})
      expectPaints(graph, inherit ? green : red, linked)

      for (let pass = 0; pass < 2; pass++) {
        // Force another write after reopening, rather than returning the original archive.
        if (pass === 1) graph.updateNode(target, { opacity: 0.75 })
        const bytes = await save(graph, path)
        const records = recordsOf(bytes)
        expect(expectDefined(records.get(target))).not.toHaveProperty('variableModeBySetMap')
        expect(records.get('1:6')?.variableModeBySetMap).toEqual(unresolved)
        if (inherit) expect(records.get('1:4')?.variableModeBySetMap).toEqual(mode(15))
        graph = await open(bytes)
        expect(graph.getNode(target)?.variableModes).toEqual({})
        expect(graph.getNodeVariableModeId('1:5', '1:11')).toBe(inherit ? '1:15' : '1:13')
        expectPaints(graph, inherit ? green : red, linked)
      }
    })
  }
}
