import { expect, test } from 'bun:test'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { geometryBlobBounds } from '@open-pencil/scene-graph/geometry'

import { canvas, graphOf, guid, layer, size, solid } from '../fixture'

const path = (blobIndex: number) => [{ blobIndex, windingRule: 'NONZERO' }]
const line = (x: number, y: number) => ({
  bytes: encodePathCommandsBlob([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x, y: -y }
  ])
})

test('resizes inherited vector outlines, but never rescales a placed outline', () => {
  const master = layer(2, 'SYMBOL', 1, { size })
  const operand = layer(3, 'VECTOR', 2, {
    size,
    fillGeometry: path(0),
    strokeGeometry: path(1)
  })
  const placed = (id: number, overrides: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: { symbolID: guid(2) },
      derivedSymbolData: [{ guidPath: { guids: [guid(3)] }, size: { x: 20, y: 10 }, ...overrides }]
    })
  const { graph, nodeIds } = graphOf(
    [
      canvas,
      master,
      operand,
      placed(4, {}),
      placed(5, { fillGeometry: path(2) }),
      placed(6, { strokeGeometry: path(3) })
    ],
    [line(40, 30), line(42, 33), line(17, 7), line(19, 9)]
  )
  const bounds = (id: number) => {
    const [child] = graph.getChildren(nodeIds.get(`0:${id}`) ?? '')
    return [child.fillGeometry, child.strokeGeometry].map((paths) => {
      const box = geometryBlobBounds(paths)
      return [box?.width, box?.height]
    })
  }
  expect(bounds(4)).toEqual([
    [20, 10],
    [21, 11]
  ])
  expect(bounds(5)).toEqual([
    [17, 7],
    [21, 11]
  ])
  expect(bounds(6)).toEqual([
    [20, 10],
    [19, 9]
  ])
  expect(bounds(2)).toEqual([
    [40, 30],
    [42, 33]
  ])
})

test('nested uniform scales compose, but saved placement is relative to its own instance', () => {
  const transform = (x: number) => ({ m00: 0, m01: -1, m02: x, m10: 1, m11: 0, m12: 6 })
  const inner = layer(2, 'SYMBOL', 1, { size })
  const group = layer(3, 'GROUP', 2, { size, transform: transform(12) })
  const shape = layer(4, 'VECTOR', 3, { size, fillGeometry: path(0), strokeGeometry: path(0) })
  const outer = layer(5, 'SYMBOL', 1, { size })
  const nested = layer(6, 'INSTANCE', 5, {
    size: { x: 80, y: 60 },
    symbolData: { symbolID: guid(2), uniformScaleFactor: 2 },
    derivedSymbolData: [
      { guidPath: { guids: [guid(4)] }, size: { x: 70, y: 60 }, fillGeometry: path(1) }
    ]
  })
  const instance = layer(7, 'INSTANCE', 1, {
    size: { x: 20, y: 15 },
    symbolData: { symbolID: guid(5), uniformScaleFactor: 0.5 },
    derivedSymbolData: [
      { guidPath: { guids: [guid(6), guid(4)] }, transform: transform(22), strokeGeometry: path(2) }
    ]
  })
  const { graph, nodeIds } = graphOf(
    [canvas, inner, group, shape, outer, nested, instance],
    [line(40, 30), line(68, 56), line(38, 31)]
  )
  const child = (id: string) => graph.getChildren(id)[0]
  const placed = child(nodeIds.get('0:7') ?? '')
  expect(placed).toMatchObject({ width: 40, height: 30 })
  const placedGroup = child(placed.id)
  const baseGroup = child(nodeIds.get('0:2') ?? '')
  expect(placedGroup).toMatchObject({ width: 40, height: 30, x: baseGroup.x, y: baseGroup.y })
  const vector = child(placedGroup.id)
  expect(vector).toMatchObject({ width: 35, height: 30, rotation: 90 })
  expect(getNodeLocalMatrix(vector)[2]).toBeCloseTo(22)
  expect(geometryBlobBounds(vector.fillGeometry)?.width).toBe(34)
  expect(geometryBlobBounds(vector.strokeGeometry)?.width).toBe(38)
  const innerGroup = child(nodeIds.get('0:6') ?? '')
  expect(innerGroup).toMatchObject({
    width: 80,
    height: 60,
    x: baseGroup.x * 2,
    y: baseGroup.y * 2
  })
  expect(geometryBlobBounds(child(innerGroup.id).fillGeometry)?.width).toBe(68)
  expect(geometryBlobBounds(child(baseGroup.id).fillGeometry)?.width).toBe(40)
})

test('a matching instance box does not cancel its explicit scale or hide an invalid one', () => {
  const instance = (id: number, uniformScaleFactor: number) =>
    layer(id, 'INSTANCE', 1, { size, symbolData: { symbolID: guid(2), uniformScaleFactor } })
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'VECTOR', 2, { size: { x: 8, y: 4 } }),
    instance(4, 1.25),
    instance(5, 0),
    instance(6, 1)
  ])
  const node = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')
  const child = (id: number) => graph.getChildren(nodeIds.get(`0:${id}`) ?? '')[0]
  expect(child(4).width).toBe(10)
  expect(node(4)?.width).toBe(40)
  expect(child(5).width).toBe(8)
  expect(node(6)?.type).toBe('INSTANCE')
  expect(diagnostics).toContainEqual({
    kind: 'instance-invalid-scale',
    count: 1,
    examples: ['0:5']
  })
})

test('an authored paint alias on a nested path resolves in the placed mode, not the master', () => {
  const collection = layer(10, 'VARIABLE_SET', 1, {
    variableSetModes: [{ id: guid(21) }, { id: guid(22) }]
  })
  const variable = layer(11, 'VARIABLE', 1, {
    variableSetID: { guid: guid(10) },
    variableDataValues: {
      entries: [0, 255].map((b, i) => ({
        modeID: guid(21 + i),
        variableData: { dataType: 'COLOR', value: { colorValue: { r: 0, g: 0, b, a: 255 } } }
      }))
    }
  })
  const paint = (id: number) => ({
    ...solid,
    colorVar: { dataType: 'ALIAS', resolvedDataType: 'COLOR', value: { alias: { guid: guid(id) } } }
  })
  const instance = (id: number, variableId: number, mode: number) =>
    layer(id, 'INSTANCE', 1, {
      symbolData: {
        symbolID: guid(4),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(5), guid(3)] },
            fillPaints: [paint(variableId)],
            strokePaints: [paint(variableId)]
          }
        ]
      },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(10) }, variableModeID: guid(mode) }]
      }
    })
  const layers = [
    canvas,
    collection,
    variable,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'ELLIPSE', 2, { fillPaints: [paint(11)] }),
    layer(4, 'SYMBOL', 1, { size }),
    layer(5, 'INSTANCE', 4, { size, symbolData: { symbolID: guid(2) } }),
    instance(6, 11, 22),
    instance(7, 11, 21),
    instance(8, 999, 21)
  ]
  const { graph, nodeIds, diagnostics } = graphOf(layers)
  const shape = (id: number) => {
    const [nested] = graph.getChildren(nodeIds.get(`0:${id}`) ?? '')
    return graph.getChildren(nested.id)[0]
  }
  expect(shape(6).fills[0]).toMatchObject({ opacity: 0.5, color: { r: 0, g: 0, b: 1 } })
  expect(shape(6).strokes[0].color).toEqual(shape(6).fills[0].color)
  expect(shape(7).fills[0].color).toEqual({ r: 0, g: 0, b: 0, a: 1 })
  const saved = graph.getNode(nodeIds.get('0:3') ?? '')?.fills
  if (!saved) throw new Error('Missing template paints')
  expect(shape(8).fills).toEqual(saved)
  expect(saved[0].color.r).toBe(1)
  expect(diagnostics).toContainEqual({
    kind: 'paint-color-variable-unresolved',
    count: 2,
    examples: ['0:8', '0:8']
  })
  const frozen = graphOf(layers, [], { resolvePaintVariables: false })
  const [nested] = frozen.graph.getChildren(frozen.nodeIds.get('0:6') ?? '')
  expect(frozen.graph.getChildren(nested.id)[0].fills).toEqual(saved)
})

test('a local style replaces a different saved color binding, not a local clear or override', () => {
  const alias = (id: number) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'COLOR',
    value: { alias: { guid: guid(id) } }
  })
  const pink = { ...solid, colorVar: alias(11) }
  const blue = { ...solid, color: { r: 0, g: 0, b: 255, a: 255 }, colorVar: alias(12) }
  const style = layer(8, 'RECTANGLE', 0, { styleType: 'FILL', fillPaints: [blue] })
  const base = {
    size,
    inheritFillStyleID: guid(8),
    inheritStrokeStyleID: guid(8),
    fillPaints: [pink],
    strokePaints: [{ ...pink, visible: false }]
  }
  const shape = layer(3, 'RECTANGLE', 2, base)
  const { graph, nodeIds } = graphOf([
    canvas,
    style,
    layer(11, 'VARIABLE', 1),
    layer(12, 'VARIABLE', 1),
    layer(2, 'SYMBOL', 1, { size }),
    shape,
    layer(4, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [{ guidPath: { guids: [guid(3)] }, fillPaints: [pink], strokePaints: [] }]
      }
    }),
    layer(5, 'RECTANGLE', 1, { ...base, fillPaints: [], strokePaints: [solid] }),
    layer(6, 'RECTANGLE', 1, { ...base, inheritFillStyleID: guid(9) }),
    layer(9, 'RECTANGLE', 0, { ...style, guid: guid(9), phase: 'REMOVED' }),
    layer(7, 'RECTANGLE', 1, { ...base, fillPaints: [{ ...pink, colorVar: alias(12) }] })
  ])
  const node = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')
  expect(node(3)?.fills[0].color.b).toBe(1)
  expect(node(3)?.strokes[0]).toMatchObject({ color: { b: 1 }, visible: false, opacity: 0.5 })
  const [copy] = graph.getChildren(nodeIds.get('0:4') ?? '')
  expect(copy.fills[0].color.r).toBe(1)
  expect(copy.strokes).toEqual([])
  expect(node(5)?.fills).toEqual([])
  expect(node(5)?.strokes[0].color.r).toBe(1)
  expect(node(6)?.fills[0].color.r).toBe(1)
  expect(node(7)?.fills[0].color.r).toBe(1)
  expect(shape.fillPaints).toEqual([pink])
})

test('a stroke style on an occurrence changes only the stroke paint unless explicitly replaced', () => {
  const blue = { ...solid, color: { r: 0, g: 0, b: 255, a: 255 } }
  const style = layer(8, 'RECTANGLE', 0, { styleType: 'FILL', fillPaints: [blue] })
  const master = layer(2, 'SYMBOL', 1, { size })
  const shape = layer(3, 'VECTOR', 2, {
    size,
    fillPaints: [solid],
    strokePaints: [solid],
    strokeWeight: 3
  })
  const placed = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [
          { guidPath: { guids: [guid(3)] }, inheritStrokeStyleID: guid(8), ...patch }
        ]
      }
    })
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    style,
    master,
    shape,
    placed(4, {}),
    placed(5, { strokePaints: [] }),
    placed(6, { strokePaints: [solid] }),
    placed(7, { inheritStrokeStyleID: guid(99) })
  ])
  const child = (id: number) => graph.getChildren(nodeIds.get(`0:${id}`) ?? '')[0]
  expect(child(4).strokes).toMatchObject([{ weight: 3, color: { r: 0, g: 0, b: 1 } }])
  expect(child(4).fills).toEqual(child(2).fills)
  expect(child(5).strokes).toEqual([])
  expect(child(6).strokes).toEqual(child(2).strokes)
  expect(child(7).strokes).toEqual(child(2).strokes)
  expect(diagnostics).toContainEqual({
    kind: 'instance-stroke-style-unresolved',
    count: 1,
    examples: ['0:7']
  })
})
