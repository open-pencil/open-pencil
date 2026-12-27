import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

const TILES: Partial<SceneNode>[] = [
  { x: 40, y: 40, width: 192, height: 128 },
  { x: 300, y: 60, width: 150, height: 100, rotation: 30 },
  { x: 520, y: 40, width: 48, height: 216 }
]

export function createMagnifiedImageScene(graph: SceneGraph, pageId: string, bytes: number[]) {
  const image = Uint8Array.from(bytes)
  const hash = computeImageHash(image)
  graph.images.set(hash, image)
  return TILES.map(
    (tile, index) =>
      graph.createNode('RECTANGLE', pageId, {
        name: `Magnified image ${index}`,
        ...tile,
        fills: [
          {
            type: 'IMAGE',
            imageHash: hash,
            imageScaleMode: 'FILL',
            color: { r: 0, g: 0, b: 0, a: 1 },
            visible: true,
            opacity: 1
          }
        ]
      }).id
  )
}
