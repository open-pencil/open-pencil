import { describe, expect, test } from 'bun:test'

import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { iconPathColor, retintIconPath, withIconTint } from '@open-pencil/scene-graph/icons'
import type { IconTintPaint } from '@open-pencil/scene-graph/icons'
import type { Color } from '@open-pencil/scene-graph/primitives'

const RED: Color = { r: 1, g: 0, b: 0, a: 0.4 }

function solid(color: Color, opacity: number): Fill {
  return { type: 'SOLID', color, opacity, visible: true }
}

function iconPath(fill: Fill, tint: IconTintPaint[]) {
  const graph = new SceneGraph()
  const path = graph.createNode('VECTOR', graph.getPages()[0].id, { fills: [fill] })
  graph.updateNode(path.id, { pluginData: withIconTint(path, tint) })
  const retint = (color: Color) => graph.updateNode(path.id, retintIconPath(path, color))
  return { path, retint }
}

describe('icon tint', () => {
  test("paints a color at its alpha times the path's own opacity, however often it is applied", () => {
    const { path, retint } = iconPath(solid({ r: 0, g: 0, b: 0, a: 1 }, 0.5), [
      { paint: 'fill', opacity: 0.5 }
    ])
    retint(RED)
    retint(RED)
    expect(path.fills[0]).toMatchObject({ color: { ...RED, a: 1 }, opacity: 0.5 * RED.a })
    expect(iconPathColor(path)).toEqual(RED)
  })

  test('reads a path tinted before its own opacity was recorded, the alpha in its color', () => {
    const { path, retint } = iconPath(solid(RED, 0.5), ['fill'])
    expect(iconPathColor(path)).toEqual(RED)
    retint({ ...RED, a: 1 })
    retint(RED)
    expect(path.fills[0]?.opacity).toBeCloseTo(0.5 * RED.a, 6)
    expect(iconPathColor(path)?.a).toBeCloseTo(RED.a, 6)
  })
})
