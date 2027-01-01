import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

const SIZE = { width: 220, height: 100 }
const STROKE = { ...solid(0.9, 0.2, 0.2), align: 'OUTSIDE' as const }

/** A component with a stroked word on a curve, over an instance that strokes it thicker. */
export function createPathInstance(graph: SceneGraph, pageId: string) {
  const component = graph.createNode('COMPONENT', pageId, { x: 20, y: 20, ...SIZE, fills: [] })
  const main = graph.createNode('TEXT', component.id, {
    ...SIZE,
    text: 'Arc',
    fontFamily: 'Inter',
    fontWeight: 400,
    italic: false,
    fontSize: 24,
    textAutoResize: 'NONE',
    strokes: [{ ...STROKE, weight: 1 }],
    strokeWeight: 1,
    textPathBox: { x: 0, y: 0, ...SIZE },
    textPathData: {
      network: {
        vertices: [
          { x: 0, y: 95 },
          { x: 220, y: 95 }
        ],
        segments: [
          { start: 0, end: 1, tangentStart: { x: 60, y: -90 }, tangentEnd: { x: -60, y: -90 } }
        ],
        regions: []
      },
      normalizedSize: { x: 220, y: 100 },
      tValue: 0,
      forward: true
    },
    derivedTextGlyphs: [
      { commandsBlob: new Uint8Array(4), x: 10, y: 82, fontSize: 24, rotation: -0.9 },
      { commandsBlob: new Uint8Array(4), x: 24, y: 66, fontSize: 24, rotation: -0.8 }
    ]
  })
  const instance = graph.createInstance(component.id, pageId, { x: 20, y: 140 })
  const copy = instance && graph.getChildren(instance.id).at(0)
  if (!copy) throw new Error('The instance has no text')
  return { mainId: main.id, copyId: copy.id, thickStrokes: [{ ...STROKE, weight: 4 }] }
}
