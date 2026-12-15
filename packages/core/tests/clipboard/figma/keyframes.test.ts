import { beforeAll, expect, test } from 'bun:test'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

const easing = { easing: 'LINEAR' as const }
const track = (from: number, to: number): KeyframeTrack => ({
  operation: 'SET',
  keyframes: [
    { time: 0, value: { type: 'FLOAT', value: from }, easing },
    { time: 1, value: { type: 'FLOAT', value: to }, easing }
  ]
})

// The copied fields hold Figma's KEYFRAME expressions, which the paste reads through.
test('a copied layer pastes with its keyframe tracks', async () => {
  const graph = new SceneGraph()
  const box = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Box',
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { opacity: track(0, 1), 'fills/0/opacity': track(0.5, 1) }
  })
  const html = expectDefined(await buildFigmaClipboardHTML([box], graph))
  const parsed = expectDefined(await parseFigmaClipboard(html))
  const target = new SceneGraph()
  const [id] = importClipboardNodes(
    parsed.nodes,
    target,
    target.getPages()[0].id,
    0,
    0,
    parsed.blobs
  )
  expect(expectDefined(target.getNode(id)).keyframeTracks).toEqual(box.keyframeTracks)
})
