import { expect, test } from 'bun:test'

import { applyDocumentPaintBindings } from '#fig/document/bindings/paint'
import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { guid } from '@open-pencil/test-support/fig/guid'

const BLACK_FILL: Fill = {
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 0.5,
  visible: true,
  blendMode: 'NORMAL'
}

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Colors')
  const accent = graph.createVariable('Accent', 'COLOR', collection.id, {
    r: 1,
    g: 1,
    b: 1,
    a: 0.2
  })
  const boundFill = { fills: [BLACK_FILL], boundVariables: { 'fills/0/color': accent.id } }
  const layer = graph.createNode('RECTANGLE', page, boundFill)
  const instance = graph.createNode('INSTANCE', page)
  // The instance's copy of the layer, named by its path.
  const copy = graph.createNode(
    'RECTANGLE',
    instance.id,
    boundFill,
    instanceLayerId(instance.id, [layer.id])
  )
  return { graph, layer, instance, copy }
}

// Figma saves a bound paint's color and opacity as the cache it draws, edits included.
test("a layer's bound paint stays as saved", () => {
  const { graph, layer } = setup()
  applyDocumentPaintBindings(graph, [layer])
  expect(layer.fills[0].color).toEqual(BLACK_FILL.color)
  expect(layer.fills[0].opacity).toBe(0.5)
})

// A copy shows its variables in its instance's context, its alpha as the paint's opacity.
// Figma refreshes it only once the color its variable gives the layer changes.
test('a saved bound paint stays through a reconcile until its variable changes', () => {
  const { graph, layer } = setup()
  applyDocumentPaintBindings(graph, [layer])
  const accent = layer.boundVariables['fills/0/color']
  reconcileVariableBindings(graph, { variables: [accent] })
  expect(layer.fills[0].opacity).toBe(0.5)
  const variable = graph.variables.get(accent)
  if (!variable) throw new Error('accent')
  variable.valuesByMode[Object.keys(variable.valuesByMode)[0]] = { r: 0, g: 1, b: 0, a: 1 }
  reconcileVariableBindings(graph, { variables: [accent] })
  expect(layer.fills[0].color).toEqual({ r: 0, g: 1, b: 0, a: 1 })
  expect(layer.fills[0].opacity).toBe(1)
})

test("an instance's copy takes its variable's color", () => {
  const { graph, copy } = setup()
  applyDocumentPaintBindings(graph, [copy])
  expect(copy.fills[0].color).toEqual({ r: 1, g: 1, b: 1, a: 1 })
  expect(copy.fills[0].opacity).toBeCloseTo(0.2)
})

// Figma draws an instance's overridden bound paint with its variable's color too, whatever color
// the override saved: a file whose variables changed since shows the new colors there.
test("a copy whose fills the instance overrides takes its variable's color", () => {
  const { graph, layer, instance, copy } = setup()
  setInstanceOverride(instance.instanceOverrides, [layer.id], 'fills', copy.fills)
  applyDocumentPaintBindings(graph, [copy])
  expect(copy.fills[0].color).toEqual({ r: 1, g: 1, b: 1, a: 1 })
  expect(copy.fills[0].opacity).toBeCloseTo(0.2)
})

test("an instance's own overridden bound paint takes its variable's color", () => {
  const { graph, instance, copy } = setup()
  graph.updateNode(instance.id, { fills: copy.fills, boundVariables: copy.boundVariables })
  const placed = graph.getNode(instance.id)
  if (!placed) throw new Error('instance')
  setInstanceOverride(placed.instanceOverrides, [], 'fills', placed.fills)
  applyDocumentPaintBindings(graph, [placed])
  expect(placed.fills[0].color).toEqual({ r: 1, g: 1, b: 1, a: 1 })
  expect(placed.fills[0].opacity).toBeCloseTo(0.2)
})

/** A fill bound to the Accent variable, saved with its Light color. */
const boundFill = (color: Color, opacity: number) => ({
  type: 'SOLID',
  color,
  opacity,
  visible: true,
  colorVar: { dataType: 'ALIAS', value: { alias: { guid: guid(4) } } }
})

test('a read gives instance copies their variable color in the instance mode, the component its saved one', () => {
  const instance = (id: number, position: string, fields: Partial<NodeChange> = {}): NodeChange =>
    ({
      guid: guid(id),
      type: 'INSTANCE',
      size: { x: 20, y: 20 },
      parentIndex: { guid: guid(2), position },
      symbolData: { symbolID: guid(5), symbolOverrides: [] },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(3) }, variableModeID: guid(11) }]
      },
      ...fields
    }) as NodeChange
  const { graph, sources } = materializeDocument([
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: guid(3),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(10), name: 'Light' },
        { id: guid(11), name: 'Dark' }
      ]
    },
    {
      guid: guid(4),
      type: 'VARIABLE',
      variableResolvedType: 'COLOR',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          {
            modeID: guid(10),
            variableData: { dataType: 'COLOR', value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } } }
          },
          {
            modeID: guid(11),
            variableData: { dataType: 'COLOR', value: { colorValue: { r: 0, g: 0, b: 1, a: 0.5 } } }
          }
        ]
      }
    },
    {
      guid: guid(5),
      type: 'SYMBOL',
      size: { x: 20, y: 20 },
      parentIndex: { guid: guid(2), position: 'a' }
    },
    {
      guid: guid(6),
      type: 'RECTANGLE',
      size: { x: 20, y: 20 },
      parentIndex: { guid: guid(5), position: 'a' },
      // Saved with an edit Figma keeps until the variable's color for the layer changes.
      fillPaints: [boundFill({ r: 0, g: 1, b: 0, a: 1 }, 1)]
    } as NodeChange,
    instance(7, 'b'),
    instance(8, 'c', {
      symbolData: {
        symbolID: guid(5),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(6)] },
            fillPaints: [boundFill({ r: 1, g: 1, b: 0, a: 1 }, 1)]
          }
        ]
      }
    } as Partial<NodeChange>)
  ] as NodeChange[])
  const fill = (id: string | undefined) => (id ? graph.getNode(id)?.fills[0] : undefined)
  const copyIn = (instanceId: number) =>
    graph.getChildren(sources.get(`1:${instanceId}`) ?? '')[0]?.id
  expect(fill('1:6')).toMatchObject({ color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1 })
  expect(fill(copyIn(7))).toMatchObject({ color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.5 })
  expect(fill(copyIn(8))).toMatchObject({ color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.5 })
})
