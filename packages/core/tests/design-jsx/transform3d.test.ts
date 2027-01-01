import { describe, expect, test } from 'bun:test'

import { renderJSX } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

const CARD = `<Frame w={300} h={200} perspective={800} perspectiveOrigin="left top" preserve3d>
  <Rectangle name="Side" w={100} h={80} transform3d="rotateY(90deg) translateZ(50px)" backface="hidden" />
  <Rectangle name="Lid" w={100} h={80} transform3d="translateZ(20px) rotateX(-30deg)" transformOrigin="20% 10px" />
</Frame>`

async function render(jsx: string) {
  const graph = new SceneGraph()
  const [root] = await renderJSX(graph, jsx)
  const node = getNodeOrThrow(graph, root.id)
  return { graph, node, children: graph.getChildren(node.id) }
}

const spaceOf = ({ node, children }: Awaited<ReturnType<typeof render>>) => [
  node.scene3d,
  ...children.map(({ transform3d, transformOrigin }) => ({ transform3d, transformOrigin }))
]

describe('3D transforms in design JSX', () => {
  test('read as CSS writes them', async () => {
    const percent = (value: number) => ({ unit: 'PERCENT', value })
    expect(spaceOf(await render(CARD))).toMatchObject([
      {
        perspective: 800,
        perspectiveOrigin: { x: percent(0), y: percent(0) },
        preserve3d: true
      },
      {
        transform3d: {
          type: 'FREEFORM',
          functions: [
            { type: 'ROTATE_Y', angle: 90 },
            { type: 'TRANSLATE_Z', offset: 50 }
          ],
          backfaceVisible: false
        },
        transformOrigin: null
      },
      {
        transform3d: { type: 'FIXED_ORDER', translateZ: 20, rotateX: -30, backfaceVisible: true },
        transformOrigin: { x: percent(20), y: { unit: 'PIXELS', value: 10 } }
      }
    ])
  })

  test('come back from the JSX they export as', async () => {
    const first = await render(CARD)
    const again = await render(sceneNodeToJSX(first.node.id, first.graph))
    expect(spaceOf(again)).toEqual(spaceOf(first))
  })

  test('leave out what CSS cannot read', async () => {
    const { node } = await render('<Rectangle w={10} h={10} transform3d="tilt(3)" />')
    expect(node.transform3d).toBeNull()
  })
})
