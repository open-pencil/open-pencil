import { expect, test } from 'bun:test'

import { buildPixsoScene } from '#pixso/scene.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { canvas, graphOf, guid, layer, size, solid } from './fixture'

test('v10.04 clips instances by default, respecting explicit settings and nested overrides', () => {
  const master = layer(2, 'SYMBOL', 1, { size, frameMaskDisabled: true })
  const nested = layer(4, 'INSTANCE', 3, { size, symbolData: { symbolID: guid(2) } })
  const copy = (id: number, disabled: boolean) =>
    layer(id, 'INSTANCE', 1, {
      size,
      frameMaskDisabled: disabled,
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(4)] }, frameMaskDisabled: !disabled }]
      }
    })
  const pixsoNodes = [
    canvas,
    master,
    layer(3, 'SYMBOL', 1, { size }),
    nested,
    copy(5, true),
    copy(6, false)
  ]
  const { graph, nodeIds } = buildPixsoScene({
    version: { app_version: 'v3.0.10.1', kiwi_version: 'v10.04' },
    documentMember: 'clip.pix',
    schemaBytes: new Uint8Array(),
    members: new Map(),
    message: { pixsoNodes }
  })
  const node = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')
  expect(node(2)?.clipsContent).toBe(false)
  expect(node(4)?.clipsContent).toBe(true)
  expect(node(5)?.clipsContent).toBe(false)
  expect(node(6)?.clipsContent).toBe(true)
  expect(graph.getChildren(node(5)?.id ?? '')[0].clipsContent).toBe(true)
  expect(graph.getChildren(node(6)?.id ?? '')[0].clipsContent).toBe(false)
  expect(nested).not.toHaveProperty('frameMaskDisabled')
  const legacy = graphOf(pixsoNodes)
  expect(legacy.graph.getNode(legacy.nodeIds.get('0:4') ?? '')?.clipsContent).toBe(false)
})

test('text properties use local string aliases in the placed mode before their snapshots', () => {
  const prop = guid(21)
  const master = layer(2, 'SYMBOL', 1, {
    componentPropDef: [
      { id: prop, type: 'TEXT', initialValue: { textValue: { characters: 'Default' } } }
    ]
  })
  const text = layer(3, 'TEXT', 2, {
    textData: { characters: 'Template' },
    componentPropRef: [{ defID: prop, componentPropNodeField: 'TEXT_DATA' }]
  })
  const collection = layer(10, 'VARIABLE_SET', 1, {
    key: 'labels',
    variableSetModes: [
      { id: guid(31), sortPosition: 'b' },
      { id: guid(30), sortPosition: 'a' }
    ]
  })
  const variable = (id: number, key: string, ...modes: RuntimeMessage[]) =>
    layer(id, 'VARIABLE', 1, {
      key,
      version: '2:0',
      variableSetID: { assetRef: { key: 'labels' } },
      variableResolvedType: 'STRING',
      variableDataValues: {
        entries: modes.map((variableData, i) => ({ modeID: guid(30 + i), variableData }))
      }
    })
  const value = (textValue: string) => ({ dataType: 'STRING', value: { textValue } })
  const alias = (id: number) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'STRING',
    value: { alias: { guid: guid(id) } }
  })
  const assign = (key: string, snapshot?: string, version = '2:0'): RuntimeMessage => ({
    defID: prop,
    ...(snapshot === undefined ? {} : { value: { textValue: { characters: snapshot } } }),
    varValue: {
      dataType: 'ALIAS',
      resolvedDataType: 'TEXT_DATA',
      value: { alias: { assetRef: { key, version } } }
    }
  })
  const copy = (id: number, assignment: RuntimeMessage, mode?: number) =>
    layer(id, 'INSTANCE', 1, {
      symbolData: { symbolID: guid(2) },
      componentPropAssignment: [assignment],
      ...(mode
        ? {
            variableModeBySetMap: {
              entries: [{ variableSetID: { guid: guid(10) }, variableModeID: guid(mode) }]
            }
          }
        : {})
    })
  const archived = assign('key', '')
  const doc = graphOf([
    canvas,
    master,
    text,
    collection,
    variable(11, 'key', alias(12), alias(12)),
    variable(12, 'target', value('Home'), value('')),
    variable(13, 'loop', alias(14)),
    variable(14, 'back', alias(13)),
    variable(15, 'dup', value('A')),
    variable(16, 'dup', value('B')),
    variable(17, 'wrong', { dataType: 'BOOLEAN', value: { boolValue: true } }),
    { ...variable(18, 'deleted', value('Removed')), phase: 'DELETED' },
    copy(40, archived),
    copy(41, assign('key', 'Stale'), 31),
    copy(42, assign('key')),
    copy(43, assign('loop', 'Loop')),
    copy(44, assign('dup', 'Ambiguous')),
    copy(45, assign('key', 'Missing mode'), 36),
    copy(46, assign('wrong', 'Wrong type')),
    copy(47, assign('key', 'Different revision', '1:0')),
    copy(48, assign('deleted', 'Gone')),
    copy(49, { defID: prop, value: { textValue: { characters: '' } } }),
    layer(50, 'SYMBOL', 1),
    layer(51, 'INSTANCE', 50, {
      symbolData: { symbolID: guid(2) },
      componentPropAssignment: [assign('target', '')]
    }),
    layer(52, 'INSTANCE', 1, {
      symbolData: {
        symbolID: guid(50),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(51)] },
            componentPropAssignments: [assign('key', 'Old')],
            variableModeBySetMap: {
              entries: [{ variableSetID: { guid: guid(10) }, variableModeID: guid(31) }]
            }
          }
        ]
      }
    })
  ])
  const child = (id: number) => doc.graph.getChildren(doc.nodeIds.get(`0:${id}`) ?? '')[0]
  expect(Array.from({ length: 10 }, (_, i) => child(40 + i).text)).toEqual([
    'Home',
    '',
    'Home',
    'Loop',
    'Ambiguous',
    'Missing mode',
    'Wrong type',
    'Different revision',
    'Gone',
    ''
  ])
  expect(doc.graph.getChildren(child(52).id)[0].text).toBe('')
  expect(doc.graph.getNode(doc.nodeIds.get('0:3') ?? '')?.text).toBe('Template')
  expect(archived).toEqual(assign('key', ''))
  expect(doc.diagnostics.find((d) => d.kind === 'instance-text-snapshot')?.count).toBe(6)
})

test('only verified, unchanged cache rows can keep a simple instance linked', () => {
  const main = layer(2, 'SYMBOL', 1, { size })
  const outline = [{ blobIndex: 0, windingRule: 'NONZERO' }]
  const shape = layer(3, 'VECTOR', 2, { size, fillGeometry: outline })
  const row = { guidPath: { guids: [guid(3)] } }
  const copy = (id: number, cache: RuntimeMessage, symbolOverrides: RuntimeMessage[] = []) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: { symbolID: guid(2), symbolOverrides },
      derivedSymbolData: [cache]
    })
  const { graph, nodeIds, diagnostics } = graphOf(
    [
      canvas,
      main,
      shape,
      copy(4, row),
      copy(5, { ...row, fillGeometry: structuredClone(outline), size: { ...size } }),
      copy(6, { ...row, size: { x: 50, y: 30 } }),
      copy(7, { ...row, fillGeometry: [] }),
      copy(8, { guidPath: { guids: [guid(99)] } }),
      copy(9, row, [{ ...row, visible: false, cornerRadius: 2 }]),
      copy(10, { ...row, unknownField: 42 }),
      copy(11, { guidPath: { guids: [guid(12)] } }),
      layer(12, 'VECTOR', 1, { size })
    ],
    [{ bytes: new Uint8Array([0]) }]
  )
  const node = (n: number) => graph.getNode(nodeIds.get(`0:${n}`) ?? '')
  for (const n of [4, 5]) {
    expect(node(n)?.componentId).toBe(node(2)?.id)
    expect(node(n)?.type).toBe('INSTANCE')
    expect(graph.getChildren(node(n)?.id ?? '')[0].componentId).toBe(node(3)?.id ?? '')
  }
  for (const n of [6, 7, 8, 9, 10, 11]) expect(node(n)?.type).toBe('FRAME')
  expect(graph.getChildren(node(6)?.id ?? '')[0].width).toBe(50)
  expect(graph.getChildren(node(7)?.id ?? '')[0].fillGeometry).toEqual([])
  expect(graph.getChildren(node(9)?.id ?? '')[0].visible).toBe(false)
  expect(diagnostics.find((d) => d.kind === 'instance-unmatched-path')?.count).toBe(2)
})

test('distinguishes empty fill reference slots from missing definitions and real false values', () => {
  const placeholder = {
    componentPropNodeField: 'INHERIT_FILL_STYLE_ID',
    defID: guid(0),
    zombieFallbackName: ''
  }
  const master = layer(2, 'SYMBOL', 1, {
    size,
    componentPropDef: [{ id: guid(11), type: 'BOOL', initialValue: { boolValue: false } }]
  })
  const refs = [
    placeholder,
    { componentPropNodeField: 'VISIBLE', defID: guid(11) },
    { ...placeholder, defID: guid(12) },
    { ...placeholder, zombieFallbackName: 'Missing' }
  ]
  const child = layer(3, 'RECTANGLE', 2, {
    size,
    visible: true,
    fillPaints: [solid],
    componentPropRef: refs
  })
  const copy = (id: number) => layer(id, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  const { graph, nodeIds, diagnostics } = graphOf([canvas, master, child, copy(4), copy(5)])
  for (const id of ['0:4', '0:5']) {
    const [placed] = graph.getChildren(nodeIds.get(id) ?? '')
    expect(placed.visible).toBe(false)
    expect(placed.fills[0]?.color.r).toBe(1)
  }
  expect(diagnostics.find((d) => d.kind === 'instance-unresolved-property')?.count).toBe(4)
  expect(diagnostics.find((d) => d.kind === 'component-property-placeholder')?.count).toBe(1)
  expect(refs).toHaveLength(4)
})
