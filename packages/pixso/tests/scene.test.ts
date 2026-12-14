import { expect, test } from 'bun:test'

import { encodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'

import { canvas, graphOf, guid, layer, size, solid } from './scene/fixture'

test('loads out-of-order layers in native fractional order, with editable text and paints', () => {
  const a = layer(
    3,
    'TEXT',
    2,
    {
      name: 'Текст',
      size,
      textData: { characters: 'Привет 🙂' },
      fontSize: 16,
      fontName: { family: 'Golos', style: 'Text DemiBold' },
      fillPaints: [solid]
    },
    'a'
  )
  const z = layer(4, 'RECTANGLE', 2, { size, name: 'Задний', visible: false }, 'z')
  const frame = layer(2, 'FRAME', 1, { size }, 'a')
  const result = graphOf([z, frame, layer(8, 'CANVAS', 0, { internalOnly: true }, 'z'), a, canvas])
  expect(result.graph.getPages().map((page) => page.name)).toEqual(['Основная'])
  expect(result.graph.getPages(true)).toHaveLength(2)
  const page = result.graph.getPages()[0]
  const [parent] = result.graph.getChildren(page.id)
  const [text, rectangle] = result.graph.getChildren(parent.id)
  expect(text).toMatchObject({
    type: 'TEXT',
    text: 'Привет 🙂',
    fontFamily: 'Golos',
    fontStyle: 'Text DemiBold',
    fontSize: 16,
    fills: [{ ...solid, visible: true, color: { r: 1, g: 0, b: 128 / 255, a: 1 } }]
  })
  expect(rectangle).toMatchObject({ type: 'RECTANGLE', visible: false })
  expect(result.diagnostics).toEqual([])
})

test('maps observed Pixso automatic, fractional-percent and pixel line-height units', () => {
  const cases = [
    { units: 'RAW', value: 1 },
    { units: 'PERCENT', value: 1.2 },
    { units: 'PIXELS', value: 24 },
    { units: 'RAW', value: 2 }
  ]
  const doc = graphOf([
    canvas,
    ...cases.map((lineHeight, index) => layer(index + 2, 'TEXT', 1, { lineHeight }))
  ])
  const [page] = doc.graph.getPages()
  expect(doc.graph.getChildren(page.id).map((node) => node.lineHeight)).toEqual([
    null,
    { unit: 'PERCENT', value: 120 },
    { unit: 'PIXELS', value: 24 },
    null
  ])
  expect(doc.diagnostics).toEqual([{ kind: 'line-height-unit', count: 1, examples: ['0:5'] }])
})

test('keeps native clipping, vector masks, borders, shadows and matched font metadata', () => {
  const doc = graphOf([
    canvas,
    layer(2, 'FRAME', 1, { borderStrokeWeightsIndependent: true, borderBottomWeight: 3 }),
    layer(3, 'GROUP', 2, { mask: true, maskType: 'OUTLINE' }),
    layer(4, 'TEXT', 2, {
      fontName: { family: 'Golos', style: 'Text DemiBold' },
      letterSpacing: { units: 'PERCENT', value: 0.02 },
      textData: {
        fontMetaData: [
          { key: { family: 'Golos', style: 'Text DemiBold' }, fontWeight: 600, fontStyle: 'NORMAL' }
        ]
      },
      fillPaints: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 127.5 }, opacity: 0.5 }],
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 25.5 },
          offset: { x: 1, y: 2 },
          radius: 4,
          spread: 1
        }
      ]
    })
  ])
  const frame = doc.graph.getNode(doc.nodeIds.get('0:2') ?? '')
  const [mask, text] = doc.graph.getChildren(frame?.id ?? '')
  expect(frame).toMatchObject({
    clipsContent: true,
    independentStrokeWeights: true,
    borderBottomWeight: 3
  })
  expect(mask).toMatchObject({ clipsContent: false, isMask: true, maskType: 'VECTOR' })
  expect(text).toMatchObject({
    fontWeight: 600,
    letterSpacing: { unit: 'PERCENT', value: 2 },
    fills: [{ opacity: 0.5, color: { a: 1 } }],
    effects: [{ type: 'DROP_SHADOW', radius: 4, color: { a: 0.1 } }]
  })
})

test('resolves locally packaged color aliases in the enclosing mode without changing sibling modes', () => {
  const assetRef = (key: string) => ({ assetRef: { key } })
  const collection = layer(10, 'VARIABLE_SET', 1, {
    key: 'colors',
    variableSetModes: [
      { id: guid(22), sortPosition: 'z' },
      { id: guid(21), sortPosition: 'a' }
    ]
  })
  const red = { r: 255, g: 0, b: 0, a: 255 },
    blue = { r: 0, g: 0, b: 255, a: 255 }
  const variable = layer(11, 'VARIABLE', 1, {
    key: 'literal',
    variableSetID: assetRef('colors'),
    variableDataValues: {
      entries: [
        { modeID: guid(21), variableData: { dataType: 'COLOR', value: { colorValue: red } } },
        { modeID: guid(22), variableData: { dataType: 'COLOR', value: { colorValue: blue } } }
      ]
    }
  })
  const alias = (key: string) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'COLOR',
    value: { alias: assetRef(key) }
  })
  const indirection = layer(12, 'VARIABLE', 1, {
    key: 'alias',
    variableSetID: assetRef('colors'),
    variableDataValues: {
      entries: [
        { modeID: guid(21), variableData: alias('literal') },
        { modeID: guid(22), variableData: alias('literal') }
      ]
    }
  })
  const paint = { ...solid, opacity: 1, colorVar: alias('alias') }
  const mode = { entries: [{ variableSetID: assetRef('colors'), variableModeID: guid(22) }] }
  const doc = graphOf(
    [
      canvas,
      collection,
      variable,
      indirection,
      layer(2, 'FRAME', 1, { variableModeBySetMap: mode }),
      layer(3, 'RECTANGLE', 2, { fillPaints: [paint] }),
      layer(4, 'RECTANGLE', 1, { fillPaints: [paint] })
    ],
    [],
    { resolvePaintVariables: true }
  )
  const pixel = (id: number) => doc.graph.getNode(doc.nodeIds.get(`0:${id}`) ?? '')?.fills[0]?.color
  expect(pixel(3)).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  expect(pixel(4)).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  const saved = graphOf([
    canvas,
    collection,
    variable,
    indirection,
    layer(2, 'RECTANGLE', 1, { fillPaints: [paint] })
  ])
  expect(saved.graph.getNode(saved.nodeIds.get('0:2') ?? '')?.fills[0]?.color).toEqual({
    r: 1,
    g: 0,
    b: 128 / 255,
    a: 1
  })
})

test('reuses the vector-network wire format and scales the saved normalized vertices', () => {
  const bytes = encodeVectorNetworkBlob(
    {
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 5, strokeCap: 'ROUND' }
      ],
      segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
      regions: []
    },
    new Map([['NONE|ROUND||', 1]])
  )
  const doc = graphOf(
    [
      canvas,
      layer(2, 'VECTOR', 1, {
        size: { x: 20, y: 20 },
        vectorData: {
          vectorNetworkBlob: 0,
          normalizedSize: { x: 10, y: 5 },
          styleOverrideTable: [{ styleID: 1, strokeCap: 'ROUND' }]
        }
      })
    ],
    [{ bytes }]
  )
  const node = doc.graph.getNode(doc.nodeIds.get('0:2') ?? '')
  expect(node?.vectorNetwork?.vertices).toMatchObject([
    { x: 0, y: 0 },
    { x: 20, y: 20, strokeCap: 'ROUND' }
  ])
})

test('imports editable text styles in UTF-16 ranges, preserving base gaps and empty fills', () => {
  const table: RuntimeMessage[] = [
    {
      styleID: 1,
      fontName: { family: 'Inter', style: 'Bold' },
      fontSize: 16,
      textDecoration: 'UNDERLINE',
      lineHeight: { units: 'PERCENT', value: 1.2 },
      fillPaints: []
    },
    { styleID: 2, letterSpacing: { units: 'PIXELS', value: 1 }, fillPaints: [solid] }
  ]
  const doc = graphOf([
    canvas,
    layer(2, 'TEXT', 1, {
      textData: {
        characters: 'A😀Z!',
        characterStyleIDs: [0, 1, 1, 0, 2],
        styleOverrideTable: table
      }
    }),
    layer(3, 'TEXT', 1, {
      textData: { characters: '😀', characterStyleIDs: [1], styleOverrideTable: table }
    })
  ])
  const get = (id: number) => doc.graph.getNode(doc.nodeIds.get(`0:${id}`) ?? '')
  expect(get(2)?.styleRuns).toMatchObject([
    {
      start: 1,
      length: 2,
      style: {
        fontWeight: 700,
        fontSize: 16,
        textDecoration: 'UNDERLINE',
        lineHeight: { unit: 'PERCENT', value: 120 },
        fills: []
      }
    },
    {
      start: 4,
      length: 1,
      style: { letterSpacing: { unit: 'PIXELS', value: 1 }, fills: [{ opacity: 0.5 }] }
    }
  ])
  expect(get(3)?.styleRuns).toEqual([])
  expect(doc.diagnostics).toContainEqual({
    kind: 'invalid-text-style-ranges',
    count: 1,
    examples: ['0:3']
  })
})

test('keeps stored rotation and translation, plus full path blobs', () => {
  const transform = { m00: 0, m01: -1, m02: 120, m10: 1, m11: 0, m12: 40 }
  const bytes = new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  const result = graphOf(
    [
      canvas,
      layer(2, 'VECTOR', 1, {
        size,
        transform,
        fillGeometry: [{ blobIndex: 0, windingRule: 'ODD' }]
      })
    ],
    [{ bytes }]
  )
  const [node] = result.graph.getChildren(result.graph.getPages()[0].id)
  const actual = getNodeLocalMatrix(node)
  for (const [index, value] of [0, -1, 120, 1, 0, 40].entries())
    expect(actual[index]).toBeCloseTo(value)
  expect(node.fillGeometry).toEqual([{ commandsBlob: bytes, windingRule: 'EVENODD' }])
  expect(result.diagnostics).toEqual([])
})

test('links literal child overrides but materializes unsupported edits without mutating the master', () => {
  const symbol = layer(2, 'SYMBOL', 1, { size })
  const child = layer(3, 'RECTANGLE', 2, { size })
  const instance = layer(4, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  const hidden = { guidPath: { guids: [guid(3)] }, visible: false }
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2), symbolOverrides: [patch] } })
  const result = graphOf([
    canvas,
    instance,
    copy(5, hidden),
    copy(8, { ...hidden, size: { x: 30, y: 30 } }),
    child,
    symbol,
    layer(6, 'FRAME', 7),
    layer(7, 'FRAME', 6)
  ])
  const [simple, custom, fallback, component] = result.graph.getChildren(
    result.graph.getPages()[0].id
  )
  expect(custom).toMatchObject({ type: 'INSTANCE', componentId: component.id })
  expect(result.graph.getChildren(custom.id)[0].visible).toBe(false)
  expect(simple).toMatchObject({ type: 'INSTANCE', componentId: component.id })
  expect(result.graph.getChildren(simple.id).map((node) => node.type)).toEqual(['RECTANGLE'])
  expect(fallback.type).toBe('FRAME')
  expect(result.graph.getChildren(fallback.id)).toMatchObject([
    { type: 'RECTANGLE', visible: false }
  ])
  expect(result.graph.getChildren(component.id)).toMatchObject([
    { type: 'RECTANGLE', visible: true }
  ])
  expect(result.diagnostics).toEqual([
    { kind: 'unreachable-layer', count: 2, examples: ['0:6', '0:7'] },
    { kind: 'instance-materialized-as-frame', count: 1, examples: ['0:8'] }
  ])
})

test('a nested variant swap uses the new root paints and clipping unless explicitly overridden', () => {
  const blue = { ...solid, color: { r: 0, g: 0, b: 255, a: 255 } }
  const outer = layer(2, 'SYMBOL', 1, { size })
  const base = layer(3, 'SYMBOL', 1, {
    size,
    fillPaints: [solid],
    strokePaints: [solid],
    dashPattern: [8, 8]
  })
  const selected = layer(4, 'SYMBOL', 1, { size, fillPaints: [blue], frameMaskDisabled: true })
  const nested = layer(5, 'INSTANCE', 2, {
    size,
    symbolData: { symbolID: guid(3) },
    fillPaints: [solid],
    strokePaints: [{ ...solid }],
    dashPattern: [8, 8],
    frameMaskDisabled: false
  })
  const swap = { guidPath: { guids: [guid(5)] }, overriddenSymbolID: guid(4) }
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2), symbolOverrides: [patch] } })
  const doc = graphOf([
    canvas,
    outer,
    base,
    selected,
    nested,
    copy(6, swap),
    copy(7, {
      ...swap,
      fillPaints: [],
      strokePaints: [blue],
      dashPattern: [8, 8],
      frameMaskDisabled: false
    })
  ])
  const preview = (id: number) => doc.graph.getChildren(doc.nodeIds.get(`0:${id}`) ?? '')[0]
  expect(preview(6)?.fills[0]?.color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  expect(preview(6)).toMatchObject({ strokes: [], clipsContent: false })
  expect(preview(7)).toMatchObject({ fills: [], clipsContent: true })
  expect(preview(7)?.strokes).toMatchObject([{ color: { r: 0, g: 0, b: 1 }, dashPattern: [8, 8] }])
})

test('an instance can reset the casing and underline of its template text', () => {
  const master = layer(2, 'SYMBOL', 1, { size })
  const text = layer(3, 'TEXT', 2, {
    textData: { characters: 'Label' },
    textCase: 'UPPER',
    textDecoration: 'UNDERLINE'
  })
  const copy = layer(4, 'INSTANCE', 1, {
    size,
    symbolData: {
      symbolID: guid(2),
      symbolOverrides: [
        { guidPath: { guids: [guid(3)] }, textCase: 'ORIGINAL', textDecoration: 'NONE' }
      ]
    }
  })
  const doc = graphOf([canvas, master, text, copy])
  expect(doc.graph.getNode(doc.nodeIds.get('0:3') ?? '')).toMatchObject({
    textCase: 'UPPER',
    textDecoration: 'UNDERLINE'
  })
  expect(doc.graph.getChildren(doc.nodeIds.get('0:4') ?? '')).toMatchObject([
    { textCase: 'ORIGINAL', textDecoration: 'NONE' }
  ])
})

test('a scoped fill-style override resolves the local style rather than using the template paints', () => {
  const blue = { ...solid, color: { r: 0, g: 0, b: 255, a: 255 } }
  const style = layer(8, 'RECTANGLE', 0, { styleType: 'FILL', fillPaints: [blue] })
  const master = layer(2, 'SYMBOL', 1, { size })
  const group = layer(3, 'GROUP', 2)
  const shape = layer(4, 'RECTANGLE', 3, { size, fillPaints: [solid] })
  const patch = { guidPath: { guids: [guid(3), guid(4)] }, inheritFillStyleID: guid(8) }
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2), symbolOverrides: [patch] } })
  const doc = graphOf([
    canvas,
    style,
    master,
    group,
    shape,
    copy(5, patch),
    copy(6, { ...patch, fillPaints: [] }),
    copy(7, { ...patch, inheritFillStyleID: guid(99) })
  ])
  const fill = (id: number) => {
    const [groupCopy] = doc.graph.getChildren(doc.nodeIds.get(`0:${id}`) ?? '')
    return doc.graph.getChildren(groupCopy.id)[0].fills
  }
  expect(fill(5)[0]?.color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  expect(fill(6)).toEqual([])
  expect(fill(7)[0]?.color).toEqual({ r: 1, g: 0, b: 128 / 255, a: 1 })
  expect(doc.diagnostics).toContainEqual({
    kind: 'instance-fill-style-unresolved',
    count: 1,
    examples: ['0:7']
  })
})

test('applies nested swaps, literal text and scoped overrides; cached geometry never wins text or visibility', () => {
  const path = (...ids: number[]) => ({ guids: ids.map(guid) })
  const prop = guid(21),
    flag = guid(22)
  const assignText = (characters: string): RuntimeMessage => ({
    defID: prop,
    varValue: { dataType: 'TEXT_DATA', value: { textDataValue: { characters } } }
  })
  const outer = layer(2, 'SYMBOL', 1, { size })
  const group = layer(3, 'GROUP', 2)
  const nested = layer(4, 'INSTANCE', 3, { size, symbolData: { symbolID: guid(5) } })
  const base = layer(5, 'SYMBOL', 1, { size })
  const alternate = layer(6, 'SYMBOL', 1, {
    size,
    componentPropDef: [
      { id: prop, type: 'TEXT', initialValue: { textValue: { characters: 'Default' } } },
      { id: flag, type: 'BOOL', initialValue: { boolValue: true } }
    ]
  })
  const text = layer(7, 'TEXT', 6, {
    size,
    textData: { characters: 'Source' },
    componentPropRef: [
      { defID: prop, componentPropNodeField: 'TEXT_DATA' },
      { defID: flag, componentPropNodeField: 'VISIBLE' }
    ]
  })
  const instance = layer(8, 'INSTANCE', 1, {
    size,
    symbolData: {
      symbolID: guid(2),
      symbolOverrides: [
        {
          guidPath: path(4),
          overriddenSymbolID: guid(6),
          componentPropAssignment: [assignText('Assigned 🙂')]
        },
        { guidPath: path(4, 7), visible: false },
        { guidPath: path(7), name: 'Must not cross nested instance' }
      ]
    },
    derivedSymbolData: [
      {
        guidPath: path(4, 7),
        size: { x: 80, y: 25 },
        textData: { characters: 'Stale' },
        visible: true
      }
    ]
  })
  const result = graphOf([canvas, outer, group, nested, base, alternate, text, instance])
  const root = result.graph.getNode(result.nodeIds.get('0:8') ?? '')
  if (!root) throw new Error('Missing placed occurrence')
  const [copiedGroup] = result.graph.getChildren(root.id)
  const [copiedNested] = result.graph.getChildren(copiedGroup.id)
  const [copiedText] = result.graph.getChildren(copiedNested.id)
  expect(copiedText).toMatchObject({
    type: 'TEXT',
    text: 'Assigned 🙂',
    visible: false,
    width: 80,
    height: 25
  })
  expect(copiedText.name).not.toBe('Must not cross nested instance')
  expect(result.graph.getNode(result.nodeIds.get('0:7') ?? '')?.text).toBe('Source')
  expect(result.diagnostics.some((item) => item.kind === 'instance-unmatched-path')).toBe(true)
})

test('reads text assignments on variant aliases using the parent declaration type', () => {
  const set = layer(2, 'FRAME', 1, {
    isStateGroup: true,
    componentPropDef: [
      { id: guid(20), type: 'TEXT', initialValue: { textValue: { characters: 'Fallback' } } }
    ]
  })
  const master = layer(3, 'SYMBOL', 2, {
    size,
    componentPropDef: [{ id: guid(21), type: 'BOOL', parentPropDefId: guid(20) }]
  })
  const text = layer(4, 'TEXT', 3, {
    textData: { characters: 'Template' },
    componentPropRef: [{ defID: guid(21), componentPropNodeField: 'TEXT_DATA' }]
  })
  const instance = layer(5, 'INSTANCE', 1, {
    size,
    symbolData: { symbolID: guid(3) },
    componentPropAssignment: [
      {
        defID: guid(21),
        varValue: { dataType: 'TEXT_DATA', value: { textDataValue: { characters: 'Вариант' } } }
      }
    ]
  })
  const doc = graphOf([canvas, set, master, text, instance])
  const id = doc.nodeIds.get('0:5') ?? ''
  expect(doc.graph.getChildren(id)).toMatchObject([{ type: 'TEXT', text: 'Вариант' }])
  expect(doc.diagnostics.some((item) => item.kind === 'instance-dynamic-property')).toBe(false)
})

test('preserves an explicitly empty text snapshot for an unresolved TEXT_DATA alias', () => {
  const prop = guid(21)
  const master = layer(2, 'SYMBOL', 1, {
    size,
    componentPropDef: [
      { id: prop, type: 'TEXT', initialValue: { textValue: { characters: 'Default' } } }
    ]
  })
  const text = layer(3, 'TEXT', 2, {
    textData: {
      characters: 'Template',
      characterStyleIDs: [1, 0, 0, 0, 0, 0, 0, 0],
      styleOverrideTable: [{ styleID: 1, fontSize: 24 }]
    },
    componentPropRef: [{ defID: prop, componentPropNodeField: 'TEXT_DATA' }]
  })
  const copy = layer(4, 'INSTANCE', 1, {
    size,
    symbolData: { symbolID: guid(2) },
    componentPropAssignment: [
      {
        defID: prop,
        value: { textValue: { characters: '' } },
        varValue: {
          dataType: 'ALIAS',
          resolvedDataType: 'TEXT_DATA',
          value: { alias: { guid: guid(99) } }
        }
      }
    ]
  })
  const doc = graphOf([canvas, master, text, copy])
  expect(doc.graph.getChildren(doc.nodeIds.get('0:4') ?? '')).toMatchObject([
    { type: 'TEXT', text: '', styleRuns: [] }
  ])
  expect(doc.diagnostics.some((item) => item.kind === 'instance-text-snapshot')).toBe(true)
  expect(doc.diagnostics.some((item) => item.kind === 'instance-text-style-ranges-replaced')).toBe(
    true
  )
})

test('enclosing override beats a nested default even when their paths use different container prefixes', () => {
  const overrides = (name: string, ...ids: number[]) => [
    { name, guidPath: { guids: ids.map(guid) } }
  ]
  const outer = layer(2, 'SYMBOL', 1, { size })
  const nested = layer(3, 'INSTANCE', 2, {
    size,
    symbolData: { symbolID: guid(4), symbolOverrides: overrides('Inner', 5, 6) }
  })
  const inner = layer(4, 'SYMBOL', 1, { size })
  const group = layer(5, 'GROUP', 4)
  const text = layer(6, 'TEXT', 5, { name: 'Template' })
  const instance = layer(7, 'INSTANCE', 1, {
    size,
    symbolData: { symbolID: guid(2), symbolOverrides: overrides('Outer', 3, 6) }
  })
  const doc = graphOf([canvas, outer, nested, inner, group, text, instance])
  const root = doc.nodeIds.get('0:7') ?? ''
  const [copiedNested] = doc.graph.getChildren(root)
  const [copiedGroup] = doc.graph.getChildren(copiedNested.id)
  expect(doc.graph.getChildren(copiedGroup.id)).toMatchObject([{ name: 'Outer' }])
})

test('materializes a physical instance child without substituting a template child', () => {
  const physical = layer(4, 'INSTANCE', 2, { size, symbolData: { symbolID: guid(6) } })
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    physical,
    layer(5, 'TEXT', 4, { textData: { characters: 'physical' }, size }),
    layer(6, 'SYMBOL', 1, { size }),
    layer(7, 'TEXT', 6, { textData: { characters: 'template' }, size }),
    layer(8, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [
          { guidPath: { guids: [guid(4), guid(5)] }, textData: { characters: 'authored' } },
          { guidPath: { guids: [guid(4), guid(7)] }, textData: { characters: 'foreign' } }
        ]
      },
      derivedSymbolData: [
        { guidPath: { guids: [guid(4), guid(5)] }, textData: { characters: 'cached' } }
      ]
    })
  ])
  const [placed] = graph.getChildren(nodeIds.get('0:8') ?? '')
  expect(graph.getChildren(placed.id).map((child) => child.text)).toEqual(['authored'])
  expect(graph.getNode(nodeIds.get('0:5') ?? '')?.text).toBe('physical')
  expect(graph.getNode(nodeIds.get('0:7') ?? '')?.text).toBe('template')
  expect(diagnostics.some((note) => note.kind === 'instance-unmatched-path')).toBe(true)
})

test('cuts component cycles when materializing nested templates', () => {
  const doc = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'INSTANCE', 2, { size, symbolData: { symbolID: guid(2) } }),
    layer(4, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2) } })
  ])
  expect(doc.graph.nodes.size).toBeLessThan(12)
  expect(doc.diagnostics.some((item) => item.kind === 'instance-component-cycle')).toBe(true)
})

test('refuses documents without pages or duplicate identities', () => {
  expect(() => graphOf([layer(2, 'FRAME', 1)])).toThrow('no root pages')
  expect(() => graphOf([canvas, layer(1, 'FRAME', 3)])).toThrow('Duplicate Pixso layer 0:1')
})
