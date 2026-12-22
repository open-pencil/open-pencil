import { describe, expect, test } from 'bun:test'

import { skottiePixels } from '#core-tests/helpers/lottie'
import {
  boxLayer,
  composition,
  fixed,
  moving
} from '#core-tests/io/formats/lottie/import/cases/helpers'
import pixelmatch from 'pixelmatch'

import { SceneGraph } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createDefaultEditorState } from '#core/editor/state'
import { previewPage } from '#core/editor/views/preview'
import { importLottie } from '#core/io/formats/lottie/import'
import { renderNodesToPixels, withHeadlessExport } from '#core/io/formats/raster'

/**
 * A box sliding across the composition through a mask that shows its left half, which the
 * import leaves out, so its layers draw the whole box.
 */
const MASKED = composition([
  {
    ...boxLayer(1, [0.2, 0.3, 0.9], { p: moving([40, 60], [120, 60]) }, {}, [40, 40]),
    hasMask: true,
    masksProperties: [
      {
        mode: 'a',
        inv: false,
        pt: fixed({
          c: true,
          v: [
            [-20, -20],
            [0, -20],
            [0, 20],
            [-20, 20]
          ],
          i: [
            [0, 0],
            [0, 0],
            [0, 0],
            [0, 0]
          ],
          o: [
            [0, 0],
            [0, 0],
            [0, 0],
            [0, 0]
          ]
        }),
        o: fixed(100)
      }
    ]
  }
])

function imported() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { nodeId, warnings } = importLottie(graph, pageId, MASKED, { name: 'Masked', x: 0, y: 0 })
  return { graph, pageId, frame: expectDefined(graph.getNode(nodeId)), warnings }
}

/** The share of pixels the canvas draws apart from Skottie at each of `times`. */
async function apart(graph: SceneGraph, pageId: string, frameId: string, times: number[]) {
  return withHeadlessExport(async (renderer, ck) =>
    times.map((time) => {
      const ours = expectDefined(
        renderNodesToPixels(ck, renderer, graph, pageId, [frameId], { scale: 1, time })
      )
      const theirs = skottiePixels(ck, MASKED, time)
      return (
        pixelmatch(ours.data, theirs, undefined, ours.width, ours.height, { threshold: 0.1 }) /
        (ours.width * ours.height)
      )
    })
  )
}

describe('a Lottie frame on the canvas', () => {
  test('draws as its file while unedited, what the import left out included', async () => {
    const { graph, pageId, frame, warnings } = imported()
    expect(warnings.map((warning) => warning.feature)).toContain('mask')
    for (const share of await apart(graph, pageId, frame.id, [0, 0.5, 0.9])) expect(share).toBe(0)
  })

  test('draws its layers once edited, and its file again when the edit is undone', async () => {
    const { graph, pageId, frame } = imported()
    expect(readLottie(frame)).not.toBeNull()
    const box = expectDefined(graph.getChildren(frame.id)[0])
    graph.updateNode(box.id, { opacity: 0.999 })
    // The layers draw the whole box, which the file's mask halves.
    const [edited] = await apart(graph, pageId, frame.id, [0.5])
    expect(edited).toBeGreaterThan(0.01)
    graph.updateNode(box.id, { opacity: 1 })
    const [restored] = await apart(graph, pageId, frame.id, [0.5])
    expect(restored).toBe(0)
  })

  test('draws its layers while its file is on its way, and the file once it arrives', async () => {
    // A file of its own, which no earlier test loaded into the shared renderer.
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const arriving = { ...MASKED, nm: 'Arriving' }
    const placed = importLottie(graph, pageId, arriving, { name: 'Arriving', x: 0, y: 0 })
    const frame = expectDefined(graph.getNode(placed.nodeId))
    const source = expectDefined(readLottie(frame)).source
    const bytes = expectDefined(graph.images.get(source))
    graph.images.delete(source)
    await withHeadlessExport(async (renderer, ck) => {
      const at = () =>
        expectDefined(
          renderNodesToPixels(ck, renderer, graph, pageId, [frame.id], { scale: 1, time: 0.5 })
        )
      const share = (ours: {
        data: Uint8Array | Uint8ClampedArray
        width: number
        height: number
      }) =>
        pixelmatch(
          ours.data,
          skottiePixels(ck, arriving, 0.5),
          undefined,
          ours.width,
          ours.height,
          {
            threshold: 0.1
          }
        ) /
        (ours.width * ours.height)
      expect(share(at())).toBeGreaterThan(0.01)
      graph.images.set(source, bytes)
      expect(share(at())).toBe(0)
    })
  })

  test('plays in preview even when none of its layers has a track', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const still = composition([boxLayer(1, [0.2, 0.3, 0.9], { p: fixed([80, 60]) })])
    const { nodeId } = importLottie(graph, pageId, still, { name: 'Still', x: 0, y: 0 })
    const frames = previewPage(graph, createDefaultEditorState(pageId)).frames
    expect(frames).toEqual([{ frameId: nodeId, layerIds: [] }])
  })
})
