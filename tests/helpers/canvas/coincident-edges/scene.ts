import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { solid } from '../paints'

const ground = solid(230 / 255, 233 / 255, 237 / 255)
const ink = solid(41 / 255, 211 / 255, 102 / 255)

function stripe(graph: SceneGraph, parent: string, width: number, height: number) {
  graph.createNode('VECTOR', parent, {
    width,
    height,
    fills: [ink],
    fillGeometry: [
      {
        windingRule: 'NONZERO',
        commandsBlob: encodePathCommandsBlob([
          { type: 'M', x: 0, y: 0 },
          { type: 'L', x: width, y: 0 },
          { type: 'L', x: width, y: -height },
          { type: 'L', x: 0, y: -height },
          { type: 'Z' }
        ])
      }
    ]
  })
}

export function clippedLayers(
  graph: SceneGraph,
  pageId: string,
  edge: 'bottom' | 'right' | 'inset'
) {
  const length = Math.fround(24.1)
  const size = edge === 'right' ? { width: length, height: 16 } : { width: 16, height: length }
  const root = graph.createNode('FRAME', pageId, {
    ...size,
    x: 13.5,
    y: -7.25,
    clipsContent: true,
    fills: [ground]
  })
  const bounds =
    edge === 'right'
      ? { width: 8, height: 16, x: length - 8 }
      : { width: 16, height: 8, y: length - 8 }
  const band = graph.createNode('FRAME', root.id, {
    ...bounds,
    clipsContent: false,
    fills: [ground]
  })
  if (edge !== 'right') {
    // The inset ends in the same output pixel but must retain its independent coverage.
    const crop = graph.createNode('FRAME', band.id, {
      x: 4,
      width: 8,
      height: edge === 'inset' ? 7.96 : 8,
      clipsContent: true,
      fills: []
    })
    const mask = graph.createNode('GROUP', crop.id, {
      width: 4,
      height: 8,
      isMask: true,
      maskType: 'VECTOR',
      fills: []
    })
    stripe(graph, mask.id, 4, 8)
    stripe(graph, crop.id, 8, 12)
  }
  graph.createNode('FRAME', root.id, {
    ...size,
    clipsContent: true,
    fills: [solid(0, 0, 0, Math.fround(0.6))]
  })
  return [root.id]
}
