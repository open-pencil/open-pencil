import { expect, test } from 'bun:test'

import { applyDocumentLayoutBindings, type SavedBoxes } from '#fig/document/bindings/layout'
import { materializeDocument } from '#fig/document/materialize'
import { mapValues } from 'es-toolkit/object'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { guid } from '@open-pencil/test-support/fig/guid'

const NOTHING_SAVED: SavedBoxes = { sizes: new Set(), placements: new Set() }

function boundFrame(savedWidth: number, boundWidth: number) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Width', 'FLOAT', collection.id, boundWidth)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: savedWidth,
    height: 24,
    boundVariables: { width: variable.id }
  })
  const edge = graph.createNode('RECTANGLE', frame.id, {
    x: savedWidth - 10,
    width: 10,
    height: 24,
    horizontalConstraint: 'MAX'
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame])
  return { frame, edge }
}

test('a bound width that resizes a layer keeps a right-pinned child at its right edge', () => {
  const { frame, edge } = boundFrame(64, 90)
  expect(frame.width).toBe(90)
  expect(edge.x).toBe(80)
})

test('a bound width within float noise of the saved one leaves the children where they are', () => {
  const { frame, edge } = boundFrame(62.4999, 62.50000001)
  expect(frame.width).toBe(62.4999)
  expect(edge.x).toBe(62.4999 - 10)
})

function flatFrameWithBoundHeight(boundHeight: number) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Height', 'FLOAT', collection.id, boundHeight)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 0,
    height: 100,
    boundVariables: { height: variable.id }
  })
  const bottom = graph.createNode('RECTANGLE', frame.id, {
    y: 90,
    width: 10,
    height: 10,
    verticalConstraint: 'MAX'
  })
  const scaled = graph.createNode('RECTANGLE', frame.id, {
    y: 20,
    width: 10,
    height: 10,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame])
  return { frame, bottom, scaled }
}

test('a bound height places the children of a layer with no width', () => {
  const { frame, bottom, scaled } = flatFrameWithBoundHeight(200)
  expect(frame.height).toBe(200)
  expect(bottom.y).toBe(190)
  expect(scaled).toMatchObject({ x: 0, y: 40, width: 10, height: 20 })
})

test('a bound width that grows a layer from no width keeps its scaled children finite', () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Width', 'FLOAT', collection.id, 40)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 0,
    height: 24,
    boundVariables: { width: variable.id }
  })
  const scaled = graph.createNode('RECTANGLE', frame.id, {
    width: 0,
    height: 24,
    horizontalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame])
  expect(frame.width).toBe(40)
  expect(scaled).toMatchObject({ x: 0, y: 0, width: 0, height: 24 })
})

test('a bound size that resizes a layer leaves the size its bound child takes', () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const frameSize = graph.createVariable('Frame', 'FLOAT', collection.id, 16)
  const iconSize = graph.createVariable('Icon', 'FLOAT', collection.id, 16)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 20,
    height: 20,
    boundVariables: { width: frameSize.id, height: frameSize.id }
  })
  const icon = graph.createNode('FRAME', frame.id, {
    width: 20,
    height: 20,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE',
    boundVariables: { width: iconSize.id, height: iconSize.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [icon, frame])
  expect(frame).toMatchObject({ width: 16, height: 16 })
  expect(icon).toMatchObject({ x: 0, y: 0, width: 16, height: 16 })
})

test('a bound size that resizes a layer leaves the box Figma saved for its child', () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const height = graph.createVariable('Height', 'FLOAT', collection.id, 20)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 24,
    height: 24,
    boundVariables: { height: height.id }
  })
  const glyph = graph.createNode('RECTANGLE', frame.id, {
    y: 2,
    width: 10,
    height: 13,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(
    graph,
    { sizes: new Set([glyph.id]), placements: new Set([glyph.id]) },
    [frame]
  )
  expect(frame.height).toBe(20)
  expect(glyph).toMatchObject({ y: 2, width: 10, height: 13 })
})

function sizeVariables(...values: number[]) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variables = values.map((value, index) =>
    graph.createVariable(`Size ${index}`, 'FLOAT', collection.id, value)
  )
  return { graph, page: graph.getPages()[0].id, variables }
}

test('a bound size that resizes a layer keeps its bound child centred', () => {
  const { graph, page, variables } = sizeVariables(16, 12)
  const [frameSize, iconSize] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 20,
    height: 20,
    boundVariables: { width: frameSize.id, height: frameSize.id }
  })
  const icon = graph.createNode('FRAME', frame.id, {
    x: 4,
    y: 4,
    width: 12,
    height: 12,
    horizontalConstraint: 'CENTER',
    verticalConstraint: 'CENTER',
    boundVariables: { width: iconSize.id, height: iconSize.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, icon])
  expect(icon).toMatchObject({ x: 2, y: 2, width: 12, height: 12 })
})

test('a bound width that resizes a layer keeps its bound child at its right edge', () => {
  const { graph, page, variables } = sizeVariables(100, 10)
  const [frameWidth, edgeWidth] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 60,
    height: 20,
    boundVariables: { width: frameWidth.id }
  })
  const edge = graph.createNode('FRAME', frame.id, {
    x: 50,
    width: 10,
    height: 20,
    horizontalConstraint: 'MAX',
    boundVariables: { width: edgeWidth.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, edge])
  expect(edge).toMatchObject({ x: 90, width: 10 })
})

test('a bound height that resizes a layer stretches a child bound only on its width', () => {
  const { graph, page, variables } = sizeVariables(40, 10)
  const [frameHeight, barWidth] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 20,
    height: 20,
    boundVariables: { height: frameHeight.id }
  })
  const bar = graph.createNode('RECTANGLE', frame.id, {
    width: 10,
    height: 20,
    verticalConstraint: 'STRETCH',
    boundVariables: { width: barWidth.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, bar])
  expect(bar).toMatchObject({ y: 0, width: 10, height: 40 })
})

test('a bound auto layout child places its own absolute children at its bound size', () => {
  const { graph, page, variables } = sizeVariables(200, 80)
  const [parentWidth, rowWidth] = variables
  const parent = graph.createNode('FRAME', page, {
    width: 100,
    height: 40,
    boundVariables: { width: parentWidth.id }
  })
  const row = graph.createNode('FRAME', parent.id, {
    width: 50,
    height: 20,
    layoutMode: 'HORIZONTAL',
    boundVariables: { width: rowWidth.id }
  })
  const glyph = graph.createNode('RECTANGLE', row.id, {
    width: 10,
    height: 10,
    layoutPositioning: 'ABSOLUTE',
    horizontalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [parent, row, glyph])
  expect(row.width).toBe(80)
  expect(glyph.width).toBe(16)
})

test('a bound child placed before its own binding applies takes its bound size at its pinned edge', () => {
  const { graph, page, variables } = sizeVariables(40, 30)
  const [frameWidth, edgeWidth] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 50,
    height: 20,
    boundVariables: { width: frameWidth.id }
  })
  const edge = graph.createNode('FRAME', frame.id, {
    width: 45,
    height: 20,
    horizontalConstraint: 'MAX',
    boundVariables: { width: edgeWidth.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, edge])
  expect(edge).toMatchObject({ x: 5, width: 30 })
})

test('a bound child listed before its bound parent still ends at its pinned edge', () => {
  const { graph, page, variables } = sizeVariables(40, 30)
  const [frameWidth, edgeWidth] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 50,
    height: 20,
    boundVariables: { width: frameWidth.id }
  })
  const edge = graph.createNode('FRAME', frame.id, {
    width: 45,
    height: 20,
    horizontalConstraint: 'MAX',
    boundVariables: { width: edgeWidth.id }
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [edge, frame])
  expect(edge).toMatchObject({ x: 5, width: 30 })
})

test('a bound size that resizes a layer still places a child whose size alone Figma saved', () => {
  const { graph, page, variables } = sizeVariables(90)
  const [frameWidth] = variables
  const frame = graph.createNode('FRAME', page, {
    width: 64,
    height: 100,
    boundVariables: { width: frameWidth.id }
  })
  const badge = graph.createNode('RECTANGLE', frame.id, {
    x: 54,
    width: 10,
    height: 10,
    horizontalConstraint: 'MAX'
  })
  applyDocumentLayoutBindings(graph, { sizes: new Set([badge.id]), placements: new Set() }, [
    frame,
    badge
  ])
  expect(badge).toMatchObject({ x: 80, width: 10, height: 10 })
})

test('a bound width that resizes a layer still places a nested instance whose size alone Figma saved', () => {
  const [sizes, compact, wide, width, leaf, card, box, nested, outer] = [
    3, 10, 11, 4, 20, 5, 6, 7, 8
  ]
  const at = (x: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 0 })
  const under = (parent: number, position: string) => ({
    parentIndex: { guid: guid(parent), position }
  })
  const changes = [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', ...under(1, '!') },
    {
      guid: guid(sizes),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(compact), name: 'Compact', sortPosition: 'a' },
        { id: guid(wide), name: 'Wide', sortPosition: 'b' }
      ]
    },
    {
      guid: guid(width),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(sizes) },
      variableDataValues: {
        entries: [
          [compact, 40],
          [wide, 64]
        ].map(([mode, value]) => ({
          modeID: guid(mode),
          variableData: { dataType: 'FLOAT', value: { floatValue: value } }
        }))
      }
    },
    { guid: guid(leaf), type: 'SYMBOL', size: { x: 10, y: 10 }, ...under(2, 'a') },
    { guid: guid(card), type: 'SYMBOL', size: { x: 100, y: 10 }, ...under(2, 'b') },
    {
      guid: guid(box),
      type: 'FRAME',
      size: { x: 40, y: 10 },
      transform: at(0),
      ...under(card, 'a'),
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'WIDTH',
            variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(width) } } }
          }
        ]
      }
    },
    {
      guid: guid(nested),
      type: 'INSTANCE',
      size: { x: 10, y: 10 },
      transform: at(30),
      horizontalConstraint: 'MAX',
      ...under(box, 'a'),
      symbolData: { symbolID: guid(leaf), symbolOverrides: [] }
    },
    {
      guid: guid(outer),
      type: 'INSTANCE',
      size: { x: 100, y: 10 },
      transform: at(0),
      ...under(2, 'c'),
      symbolData: { symbolID: guid(card), symbolOverrides: [] },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(sizes) }, variableModeID: guid(wide) }]
      }
    }
  ] as NodeChange[]
  const { graph, sources } = materializeDocument(changes, [], { derivedBounds: true })
  const outerId = sources.get(`1:${outer}`) ?? ''
  const [placedBox] = graph.getChildren(outerId)
  const [placedNested] = graph.getChildren(placedBox.id)
  expect(placedBox.width).toBe(64)
  expect(placedNested).toMatchObject({ x: 54, width: 10 })
})

type Constraint = SceneNode['horizontalConstraint']

type BoundSize = { width: number } | { height: number } | { width: number; height: number }

interface LockedChildCase {
  parent: BoundSize
  constraints: [Constraint, Constraint]
  childBinding?: BoundSize
  locked?: boolean
  child?: Partial<SceneNode>
}

function childOfBoundParent({
  parent,
  constraints,
  childBinding = { height: 20 },
  locked = true,
  child: props = {}
}: LockedChildCase) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = (name: string, value: number) =>
    graph.createVariable(name, 'FLOAT', collection.id, value).id
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 80,
    boundVariables: mapValues(parent, (value, field) => variable(`Frame ${field}`, value))
  })
  const [horizontalConstraint, verticalConstraint] = constraints
  const child = graph.createNode('RECTANGLE', frame.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 20,
    horizontalConstraint,
    verticalConstraint,
    targetAspectRatio: locked ? { x: 2, y: 1 } : null,
    boundVariables: mapValues(childBinding, (value, field) => variable(`Child ${field}`, value)),
    ...props
  })
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [frame, child])
  return child
}

const WIDER = { width: 200 }
const TALLER = { height: 160 }
const BOTH = { ...WIDER, ...TALLER }

test.each([
  ['wider', 'STRETCH', 'MIN', WIDER, { height: 20 }, { x: 10, y: 10, width: 140, height: 70 }],
  ['wider', 'SCALE', 'MIN', WIDER, { height: 20 }, { x: 20, y: 10, width: 80, height: 40 }],
  ['taller', 'MIN', 'STRETCH', TALLER, { width: 40 }, { x: 10, y: 10, width: 200, height: 100 }],
  ['taller', 'MIN', 'SCALE', TALLER, { width: 40 }, { x: 10, y: 20, width: 80, height: 40 }],
  ['both', 'STRETCH', 'MIN', BOTH, { height: 20 }, { width: 140, height: 70 }],
  ['both', 'MIN', 'SCALE', BOTH, { width: 40 }, { width: 80, height: 40 }]
] satisfies [
  string,
  Constraint,
  Constraint,
  LockedChildCase['parent'],
  LockedChildCase['childBinding'],
  object
][])(
  'a locked child bound to its own size keeps its ratio when its bound parent grows %s (%s/%s)',
  (_growth, horizontal, vertical, parent, childBinding, box) => {
    const child = childOfBoundParent({ parent, constraints: [horizontal, vertical], childBinding })
    expect(child).toMatchObject(box)
  }
)

test('a locked child bound to a new size takes it when a bound parent resizes it', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    childBinding: { height: 30 }
  })
  expect(child.height).toBe(30)
})

test('a child bound to its own width stretches with a bound parent', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    childBinding: { width: 40 },
    locked: false
  })
  expect(child).toMatchObject({ x: 10, width: 140, height: 20 })
})

test('a locked child bound within float noise of its own size keeps its ratio', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    child: { height: Math.fround(20.000001) }
  })
  expect(child).toMatchObject({ width: 140, height: 70 })
})

test('a locked child bound to a missing variable keeps that side when a bound parent resizes it', () => {
  const child = childOfBoundParent({
    parent: WIDER,
    constraints: ['STRETCH', 'MIN'],
    child: { boundVariables: { height: 'VariableID:missing' } }
  })
  expect(child).toMatchObject({ x: 10, width: 140, height: 20 })
})

test('a bound child keeps the size its instance overrides when a bound parent resizes it', () => {
  const { graph, page, variables } = sizeVariables(64, 20)
  const [frameWidth, barWidth] = variables
  const instance = graph.createNode('INSTANCE', page, { width: 100, height: 10 })
  const frame = graph.createNode('FRAME', instance.id, {
    width: 40,
    height: 10,
    boundVariables: { width: frameWidth.id }
  })
  const bar = graph.createNode('RECTANGLE', frame.id, {
    x: 10,
    width: 44,
    height: 10,
    horizontalConstraint: 'STRETCH',
    boundVariables: { width: barWidth.id }
  })
  setInstanceOverride(instance.instanceOverrides, instance.id, bar.id, 'width', 44)
  applyDocumentLayoutBindings(graph, NOTHING_SAVED, [instance, frame, bar])
  expect(frame.width).toBe(64)
  expect(bar.width).toBe(44)
})

function labelUnderBoundBox(
  saved: (box: number, label: number) => NodeChange['derivedSymbolData']
) {
  const [sizes, regular, compact, height, card, box, label, outer] = [3, 10, 11, 4, 5, 6, 7, 8]
  const at = (y: number) => ({ m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: y })
  const under = (parent: number, position: string) => ({
    parentIndex: { guid: guid(parent), position }
  })
  const changes = [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', ...under(1, '!') },
    {
      guid: guid(sizes),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(regular), name: 'Regular', sortPosition: 'a' },
        { id: guid(compact), name: 'Compact', sortPosition: 'b' }
      ]
    },
    {
      guid: guid(height),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(sizes) },
      variableDataValues: {
        entries: [
          [regular, 24],
          [compact, 20]
        ].map(([mode, value]) => ({
          modeID: guid(mode),
          variableData: { dataType: 'FLOAT', value: { floatValue: value } }
        }))
      }
    },
    { guid: guid(card), type: 'SYMBOL', size: { x: 24, y: 24 }, ...under(2, 'a') },
    {
      guid: guid(box),
      type: 'FRAME',
      size: { x: 24, y: 24 },
      transform: at(0),
      ...under(card, 'a'),
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'HEIGHT',
            variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(height) } } }
          }
        ]
      }
    },
    {
      guid: guid(label),
      type: 'ROUNDED_RECTANGLE',
      size: { x: 24, y: 10 },
      transform: at(14),
      horizontalConstraint: 'STRETCH',
      verticalConstraint: 'MAX',
      ...under(box, 'a')
    },
    {
      guid: guid(outer),
      type: 'INSTANCE',
      size: { x: 24, y: 24 },
      transform: at(0),
      ...under(2, 'b'),
      symbolData: { symbolID: guid(card), symbolOverrides: [] },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(sizes) }, variableModeID: guid(compact) }]
      },
      derivedSymbolData: saved(box, label)
    }
  ] as NodeChange[]
  const { graph, sources } = materializeDocument(changes, [], { derivedBounds: true })
  const [placedBox] = graph.getChildren(sources.get(`1:${outer}`) ?? '')
  const [placedLabel] = graph.getChildren(placedBox.id)
  return { box: placedBox, label: placedLabel }
}

const LABEL_SAVED_AT_10 = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 10 }

test('a bound height that resizes a layer leaves a child where Figma saved its position alone', () => {
  // Figma saves only what changed: the label kept its width, so its position alone.
  const { box, label } = labelUnderBoundBox((boxId, labelId) => [
    { guidPath: { guids: [guid(boxId), guid(labelId)] }, transform: LABEL_SAVED_AT_10 }
  ])
  expect(box.height).toBe(20)
  expect(label).toMatchObject({ y: 10, width: 24, height: 10 })
})

test('a size-only record after a saved position keeps the child where Figma saved it', () => {
  const { label } = labelUnderBoundBox((boxId, labelId) => {
    const guidPath = { guids: [guid(boxId), guid(labelId)] }
    return [
      { guidPath, transform: LABEL_SAVED_AT_10 },
      { guidPath, size: { x: 24, y: 10 } }
    ]
  })
  expect(label).toMatchObject({ y: 10, width: 24, height: 10 })
})
