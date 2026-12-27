import { describe, expect, test } from 'bun:test'

import { SceneGraph, type Fill, type Stroke } from '@open-pencil/scene-graph'
import { iconTintColor, retintIconPath, withIconTint } from '@open-pencil/scene-graph/icons'
import type { IconTintPaint } from '@open-pencil/scene-graph/icons'
import type { Color } from '@open-pencil/scene-graph/primitives'

const RED: Color = { r: 1, g: 0, b: 0, a: 0.4 }

function solid(color: Color, opacity: number): Fill {
  return { type: 'SOLID', color, opacity, visible: true }
}

function iconPath(fills: Fill[], tint: IconTintPaint[], strokes: Stroke[] = []) {
  const graph = new SceneGraph()
  const path = graph.createNode('VECTOR', graph.getPages()[0].id, { fills, strokes })
  graph.updateNode(path.id, { pluginData: withIconTint(path, tint) })
  const retint = (color: Color) => graph.updateNode(path.id, retintIconPath(path, color))
  return { graph, path, retint }
}

describe('icon tint', () => {
  test("paints a color at its alpha times the path's own opacity, however often it is applied", () => {
    const { path, retint } = iconPath(
      [solid({ r: 0, g: 0, b: 0, a: 1 }, 0.5), solid({ r: 0, g: 0, b: 0, a: 1 }, 0.75)],
      [{ paint: 'fill', opacities: [0.5, 0.75] }]
    )
    retint(RED)
    retint(RED)
    expect(path.fills.map(({ color, opacity }) => ({ color, opacity }))).toEqual([
      { color: { ...RED, a: 1 }, opacity: 0.5 * RED.a },
      { color: { ...RED, a: 1 }, opacity: 0.75 * RED.a }
    ])
    expect(iconTintColor([path])).toEqual(RED)
  })

  test('reads a path tinted before its own opacity was recorded, the alpha in its color', () => {
    const { path, retint } = iconPath([solid(RED, 0.5)], ['fill'])
    expect(iconTintColor([path])).toEqual(RED)
    retint({ ...RED, a: 1 })
    retint(RED)
    expect(path.fills[0]?.opacity).toBeCloseTo(0.5 * RED.a, 6)
    expect(iconTintColor([path])?.a).toBeCloseTo(RED.a, 6)
  })

  test("reads each paint's opacity as its own once its list no longer lines up with the record", () => {
    const black = { r: 0, g: 0, b: 0, a: 1 }
    const { graph, path, retint } = iconPath(
      [solid(black, 0.5), solid(black, 0.75)],
      [{ paint: 'fill', opacities: [0.5, 0.75] }]
    )
    graph.updateNode(path.id, { fills: [solid(black, 0.75)] })
    retint({ ...RED, a: 1 })
    expect(path.fills[0]?.opacity).toBe(0.75)
  })

  test('reads the alpha from a paint with an opacity of its own, past one drawn at none', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 }
    const { path, retint } = iconPath(
      [solid(black, 0)],
      [
        { paint: 'fill', opacities: [0] },
        { paint: 'stroke', opacities: [1] }
      ],
      [{ ...solid(black, 1), weight: 2, align: 'CENTER' }]
    )
    retint({ ...RED, a: 0.25 })
    expect(iconTintColor([path])).toEqual({ ...RED, a: 0.25 })
  })
})
