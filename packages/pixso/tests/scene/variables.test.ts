import { expect, test } from 'bun:test'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { canvas, graphOf, guid, layer, solid } from './fixture'

const asset = (key: string, version?: string): RuntimeMessage => {
  if (version) return { assetRef: { key, version } }
  return { assetRef: { key } }
}
const alias = (key: string, version?: string) => ({
  dataType: 'ALIAS',
  resolvedDataType: 'COLOR',
  value: { alias: asset(key, version) }
})
const red = { r: 255, g: 0, b: 0, a: 255 },
  blue = { r: 0, g: 0, b: 255, a: 255 }
const color = (colorValue: RuntimeMessage) => ({
  dataType: 'COLOR',
  resolvedDataType: 'COLOR',
  value: { colorValue }
})
const collection = (n: number, version: string) =>
  layer(n, 'VARIABLE_SET', 1, {
    name: `Colors ${version}`,
    key: 'colors',
    version,
    variableSetModes: [
      { id: guid(n + 20), sortPosition: 'z', name: 'Dark' },
      { id: guid(n + 10), sortPosition: 'a', name: 'Light' }
    ]
  })
const variable = (
  n: number,
  key: string,
  version: string,
  first: RuntimeMessage,
  second: RuntimeMessage,
  c = 10
) =>
  layer(n, 'VARIABLE', 1, {
    name: `Tone ${n}`,
    key,
    version,
    variableSetID: asset('colors', version),
    variableDataValues: {
      entries: [
        { modeID: guid(c + 10), variableData: first },
        { modeID: guid(c + 20), variableData: second }
      ]
    }
  })

test('two revisions sharing a key need the exact revision of both the color and its collection', () => {
  const box = (n: number, version?: string) =>
    layer(n, 'RECTANGLE', 1, { fillPaints: [{ ...solid, colorVar: alias('primary', version) }] })
  const inputs = [
    canvas,
    collection(10, 'old'),
    collection(11, 'new'),
    variable(12, 'primary', 'old', color(red), color(blue)),
    variable(13, 'primary', 'new', color(blue), color(red), 11),
    box(2, 'old'),
    box(3, 'new'),
    box(4),
    box(5, 'missing')
  ]
  const doc = graphOf(inputs, [], { resolvePaintVariables: true })
  const b = (n: number) => doc.graph.getNode(doc.nodeIds.get(`0:${n}`) ?? '')?.fills[0].color.b
  expect([b(2), b(3), b(4), b(5)]).toEqual([0, 1, 128 / 255, 128 / 255])
  expect(doc.diagnostics.find((d) => d.kind === 'paint-color-variable-unresolved')?.count).toBe(2)
  expect(doc.graph.variableCollections.size).toBe(2)
  expect(doc.graph.variables.size).toBe(2)
})

test('binds only matching solid paints in the placed mode without shifting or erasing local opacity', () => {
  const selection = { entries: [{ variableSetID: asset('colors', '1'), variableModeID: guid(30) }] }
  const paint = { ...solid, color: blue, opacity: 1, colorVar: alias('accent', '1') }
  const inputs = [
    canvas,
    collection(10, '1'),
    variable(11, 'accent', '1', color(red), color(blue)),
    layer(2, 'FRAME', 1, { variableModeBySetMap: selection }),
    layer(3, 'RECTANGLE', 2, { fillPaints: [paint], strokePaints: [paint] }),
    layer(4, 'RECTANGLE', 1, { fillPaints: [paint] }),
    layer(5, 'RECTANGLE', 2, { fillPaints: [{ ...paint, opacity: 0.4 }] }),
    layer(6, 'RECTANGLE', 2, { fillPaints: [{ type: 'UNKNOWN' }, paint] }),
    layer(7, 'RECTANGLE', 2, { fillPaints: [{ ...paint, colorVar: alias('accent', '2') }] }),
    layer(8, 'RECTANGLE', 2, { fillPaints: [solid, paint] })
  ]
  const doc = graphOf(inputs)
  const [v] = doc.graph.variables.values()
  const bindings = (n: number, d = doc) =>
    d.graph.getNode(d.nodeIds.get(`0:${n}`) ?? '')?.boundVariables
  expect(bindings(3)).toEqual({ 'fills/0/color': v.id, 'strokes/0/color': v.id })
  expect(bindings(8)).toEqual({ 'fills/1/color': v.id })
  for (const i of [4, 5, 6, 7]) expect(bindings(i)).toEqual({})
  expect(bindings(3, graphOf(inputs, [], { resolvePaintVariables: false }))).toEqual({})
})

test('links explicit linear spacing aliases only when the placed mode and saved length agree', () => {
  const length = (floatValue: number) => ({ dataType: 'FLOAT', value: { floatValue } })
  const usage = (variableField: string, version = '1') => ({
    variableField,
    variableData: {
      dataType: 'ALIAS',
      resolvedDataType: 'FLOAT',
      value: { alias: asset('space', version) }
    }
  })
  const frame = (id: number, entries: RuntimeMessage[], extra: RuntimeMessage = {}) =>
    layer(id, 'FRAME', 2, {
      stackMode: 'VERTICAL',
      stackSpacing: 12,
      stackPaddingLeft: 12,
      stackPaddingTop: 8,
      variableConsumptionMap: { entries },
      ...extra
    })
  const gap = usage('STACK_SPACING')
  const inputs = [
    canvas,
    collection(10, '1'),
    variable(11, 'space', '1', length(0), length(12)),
    layer(2, 'FRAME', 1, {
      variableModeBySetMap: {
        entries: [{ variableSetID: asset('colors', '1'), variableModeID: guid(30) }]
      }
    }),
    frame(3, [gap, usage('STACK_PADDING_LEFT'), usage('STACK_PADDING_TOP')]),
    frame(4, [gap, usage('STACK_SPACING', 'old')]),
    frame(5, [gap], { stackMode: 'GRID' }),
    frame(6, [usage('STACK_SPACING', 'old')]),
    frame(7, [
      {
        ...gap,
        variableData: {
          dataType: 'EXPRESSION',
          resolvedDataType: 'FLOAT',
          value: gap.variableData.value
        }
      }
    ]),
    frame(8, [{ ...gap, variableData: { ...gap.variableData, resolvedDataType: 'STRING' } }]),
    frame(9, [gap], {
      stackSpacing: 0,
      variableModeBySetMap: {
        entries: [{ variableSetID: asset('colors', '1'), variableModeID: guid(20) }]
      }
    })
  ]
  const before = structuredClone(inputs)
  const { graph, nodeIds, diagnostics } = graphOf(inputs)
  const [space] = graph.variables.values()
  const bound = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')?.boundVariables
  expect(bound(3)).toEqual({ itemSpacing: space.id, paddingLeft: space.id })
  for (const id of [4, 5, 6, 7, 8]) expect(bound(id)).toEqual({})
  expect(bound(9)).toEqual({ itemSpacing: space.id })
  expect(diagnostics.find((d) => d.kind === 'variable-bindings')?.count).toBe(6)
  expect(inputs).toEqual(before)
})

test('creates only complete local variables, preserving forward aliases, falsy values and declared modes', () => {
  const literal = (dataType: string, value: RuntimeMessage) => ({ dataType, value })
  const aliasTo = (n: number) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'COLOR',
    value: { alias: { guid: guid(n) } }
  })
  const dark = { entries: [{ variableSetID: asset('colors', '1'), variableModeID: guid(30) }] }
  const records = [
    canvas,
    layer(2, 'FRAME', 1, { variableModeBySetMap: dark }),
    layer(3, 'RECTANGLE', 2),
    layer(4, 'RECTANGLE', 1),
    variable(12, 'alias', '1', aliasTo(11), aliasTo(11)),
    variable(13, 'loop', '1', aliasTo(14), color(red)),
    variable(14, 'back', '1', aliasTo(13), color(blue)),
    variable(15, 'invalid', '1', aliasTo(99), color(blue)),
    variable(16, 'different', '1', literal('STRING', { textValue: 'abc' }), color(red)),
    variable(17, 'wrong-type', '1', aliasTo(19), aliasTo(19)),
    variable(
      18,
      'opacity',
      '1',
      literal('FLOAT', { floatValue: 0 }),
      literal('FLOAT', { floatValue: 0.5 })
    ),
    variable(
      19,
      'word',
      '1',
      literal('STRING', { textValue: '' }),
      literal('STRING', { textValue: 'Y' })
    ),
    variable(
      21,
      'flag',
      '1',
      literal('BOOLEAN', { boolValue: false }),
      literal('BOOLEAN', { boolValue: true })
    ),
    {
      ...variable(22, 'broken', '1', color(red), color(blue)),
      variableDataValues: { entries: [] }
    },
    { ...variable(23, 'gone', '1', color(red), color(blue)), phase: 'DELETED' },
    {
      ...variable(11, 'original', '1', color(red), color(blue)),
      variableScopes: ['SHAPE_FILL'],
      description: 'Base color'
    },
    collection(10, '1')
  ]
  const before = structuredClone(records)
  const { graph, nodeIds, diagnostics } = graphOf(records)
  expect(graph.variableCollections.size).toBe(1)
  const [colors] = graph.variableCollections.values()
  expect(colors.modes.map((m) => m.name)).toEqual(['Light', 'Dark'])
  expect(colors.defaultModeId).toBe(colors.modes[0].modeId)
  const variableFor = (n: number) =>
    [...graph.variables.values()].find((v) => v.name === `Tone ${n}`)
  const id = (n: number) => variableFor(n)?.id ?? ''
  expect(graph.variables.size).toBe(5)
  expect(variableFor(11)).toMatchObject({
    type: 'COLOR',
    scopes: ['SHAPE_FILL'],
    description: 'Base color'
  })
  expect(variableFor(12)?.valuesByMode[colors.defaultModeId]).toEqual({ aliasId: id(11) })
  expect(graph.resolveVariableForNode(nodeIds.get('0:3') ?? '', id(12))).toMatchObject({
    b: 1,
    r: 0
  })
  expect(graph.resolveVariableForNode(nodeIds.get('0:4') ?? '', id(12))).toMatchObject({
    b: 0,
    r: 1
  })
  expect([18, 19, 21].map((n) => graph.resolveVariable(id(n)))).toEqual([0, '', false])
  expect(graph.getNode(nodeIds.get('0:3') ?? '')?.variableModes).toEqual({})
  expect(diagnostics.find((d) => d.kind === 'variable-unresolved')?.count).toBe(6)
  expect(records).toEqual(before)
})
