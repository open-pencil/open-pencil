import { beforeAll, expect, test } from 'bun:test'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

const TRACKS: Record<string, KeyframeTrack> = {
  opacity: {
    operation: 'SET',
    keyframes: [
      { time: 0, value: { type: 'FLOAT', value: 0 }, easing: easingPreset('LINEAR') },
      { time: 0.75, value: { type: 'FLOAT', value: 1 }, easing: easingPreset('OUT_CUBIC') }
    ]
  },
  'motion/translation': {
    operation: 'SET',
    keyframes: [
      { time: 0, value: { type: 'VECTOR', value: { x: 0, y: 0 } }, easing: easingPreset('LINEAR') },
      {
        time: 1.5,
        value: { type: 'VECTOR', value: { x: 40, y: -20 } },
        easing: easingPreset('CUSTOM_SPRING')
      }
    ]
  },
  'fills/0/color': {
    operation: 'SET',
    keyframes: [
      {
        time: 0.25,
        value: { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } },
        easing: easingPreset('LINEAR')
      },
      {
        time: 1,
        value: { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } },
        easing: easingPreset('HOLD')
      }
    ]
  },
  width: {
    operation: 'OFFSET',
    keyframes: [
      { time: 0, value: { type: 'FLOAT', value: 0 }, easing: easingPreset('LINEAR') },
      { time: 2, value: { type: 'FLOAT', value: 60 }, easing: easingPreset('IN_CUBIC') }
    ]
  }
}

/** A frame whose box fades, moves, changes colour and grows, its timeline set. */
function scene(): { graph: SceneGraph; frame: SceneNode } {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, {
    name: 'Scene',
    width: 400,
    height: 300,
    timeline: { duration: 3, autoplay: false, loop: true, muted: false }
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Box',
    width: 80,
    height: 80,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: structuredClone(TRACKS)
  })
  return { graph, frame }
}

const named = (graph: SceneGraph, name: string) =>
  expectDefined([...graph.getAllNodes()].find((node) => node.name === name))

test('a saved file keeps its layers’ keyframes and its frames’ timelines', async () => {
  const { graph } = scene()
  const bytes = (await exportFigFile(graph)).slice().buffer as ArrayBuffer
  const reopened = await parseFigFile(bytes, { populate: 'all' })
  expect(named(reopened, 'Box').keyframeTracks).toEqual(TRACKS)
  expect(named(reopened, 'Scene').timeline).toEqual({
    duration: 3,
    autoplay: false,
    loop: true,
    muted: false
  })
  expect([...reopened.getAllNodes()].some((node) => node.name.startsWith('Keyframe'))).toBe(false)
})

test('a copy pasted back keeps its keyframes', async () => {
  const { graph, frame } = scene()
  const html = expectDefined(await buildFigmaClipboardHTML([frame], graph))
  const parsed = expectDefined(await parseFigmaClipboard(html))
  const target = new SceneGraph()
  importClipboardNodes(parsed.nodes, target, target.getPages()[0].id, 0, 0, parsed.blobs)
  expect(named(target, 'Box').keyframeTracks).toEqual(TRACKS)
})
