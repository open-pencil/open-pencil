import { beforeAll, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import { SHAPE_ADDRESS, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

const triangle = (peak: number): VectorNetwork =>
  parseSVGPath(`M0 40 L20 ${peak} L40 40 Z`, 'NONZERO')

const TRACK: KeyframeTrack = {
  operation: 'SET',
  keyframes: [
    { time: 0, value: { type: 'PATH', value: triangle(0) }, easing: easingPreset('LINEAR') },
    { time: 0.5, value: { type: 'PATH', value: triangle(20) }, easing: easingPreset('OUT_CUBIC') }
  ]
}

function shapedGraph(): SceneGraph {
  const graph = new SceneGraph()
  graph.createNode('VECTOR', graph.getPages()[0].id, {
    name: 'Morph',
    width: 40,
    height: 40,
    vectorNetwork: triangle(0),
    keyframeTracks: { [SHAPE_ADDRESS]: TRACK }
  })
  return graph
}

const morphOf = (graph: SceneGraph) =>
  expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Morph'))

describe('shape keyframes in .fig files', () => {
  test('are kept beside the layer and read back onto its path', async () => {
    const bytes = await exportFigFile(shapedGraph())
    const track = morphOf(await parseFigFile(bytes.slice().buffer)).keyframeTracks[SHAPE_ADDRESS]
    expect(track.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 0.5])
    expect(track.keyframes[1].easing).toEqual(easingPreset('OUT_CUBIC'))
    const value = track.keyframes[1].value
    expect(value.type === 'PATH' && value.value.vertices[1]).toMatchObject({ x: 20, y: 20 })
  })

  test('write no keyframe records Figma would read, only plugin data', async () => {
    const { nodeChanges } = await parseFigBuffer(
      (await exportFigFile(shapedGraph())).slice().buffer
    )
    expect(nodeChanges.some((record) => record.type === 'KEYFRAME_TRACK')).toBe(false)
    const morph = expectDefined(nodeChanges.find((record) => record.name === 'Morph'))
    expect(morph.pluginData?.map((entry) => entry.key)).toContain(
      OPEN_PENCIL_PLUGIN_DATA.shapeTrack.key
    )
  })
})
