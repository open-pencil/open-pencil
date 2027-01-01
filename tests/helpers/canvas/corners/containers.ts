import type { SceneGraph } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'

/**
 * A filled section and component set rounded on two corners alone, and the set again with
 * round-ended dashes on sides of their own weights.
 */
export function createContainerCornersScene(graph: SceneGraph, pageId: string): void {
  const containers = [
    { type: 'SECTION', dashed: false },
    { type: 'COMPONENT_SET', dashed: false },
    { type: 'COMPONENT_SET', dashed: true }
  ] as const
  for (const [column, { type, dashed }] of containers.entries()) {
    graph.createNode(type, pageId, {
      x: 60 + column * 270,
      y: 80,
      width: 200,
      height: 200,
      fills: [colorToFill('#cce6ff')],
      independentCorners: true,
      topLeftRadius: 48,
      bottomRightRadius: 24,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0.6, g: 0.2, b: 0.9, a: 1 },
          opacity: 1,
          visible: true,
          weight: 4,
          align: 'INSIDE',
          ...(dashed && { cap: 'ROUND', dashPattern: [16, 12] })
        }
      ],
      independentStrokeWeights: dashed,
      borderTopWeight: 4,
      borderRightWeight: 4,
      borderBottomWeight: 4,
      borderLeftWeight: 4
    })
  }
}
