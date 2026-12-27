import { describe, expect, test } from 'bun:test'

import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import {
  animatedLayer,
  keyframeTracksFromSpec,
  keyframeTracksToSpec,
  layerMotionAt,
  shapeTrackData,
  shapeTrackOfData,
  SHAPE_ADDRESS,
  type KeyframeTrack
} from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A triangle with a filled region, its point `peak` up. */
const triangle = (peak: number): VectorNetwork =>
  parseSVGPath(`M0 40 L20 ${peak} L40 40 Z`, 'NONZERO')

const shapeTrack = (...shapes: VectorNetwork[]): KeyframeTrack => ({
  operation: 'SET',
  keyframes: shapes.map((value, index) => ({
    time: index,
    value: { type: 'PATH', value },
    easing: easingPreset('LINEAR')
  }))
})

const vector = (network: VectorNetwork, track: KeyframeTrack) =>
  createDefaultNode(() => 'path', 'VECTOR', {
    vectorNetwork: network,
    keyframeTracks: { [SHAPE_ADDRESS]: track }
  })

describe('shape keyframes', () => {
  test('a path moves each point straight between two shapes', () => {
    const node = vector(triangle(0), shapeTrack(triangle(0), triangle(20)))
    const value = layerMotionAt(node, 0.5).get(SHAPE_ADDRESS)
    expect(value?.type === 'PATH' && value.value.vertices[1]).toMatchObject({ x: 20, y: 10 })
    const drawn = expectDefined(animatedLayer(node, layerMotionAt(node, 0.5)).fields.vectorNetwork)
    expect(drawn.vertices[1]).toMatchObject({ x: 20, y: 10 })
    // The layer keeps its own fill regions.
    expect(drawn.regions).toBe(expectDefined(node.vectorNetwork).regions)
  })

  test('shapes of different points hold until the next keyframe', () => {
    const square = parseSVGPath('M0 0 L40 0 L40 40 L0 40 Z', 'NONZERO')
    const node = vector(triangle(0), shapeTrack(triangle(0), square))
    const value = layerMotionAt(node, 0.5).get(SHAPE_ADDRESS)
    expect(value?.type === 'PATH' && value.value.vertices).toHaveLength(triangle(0).vertices.length)
  })

  test('a layer whose path was edited to other points stays as it is', () => {
    const square = parseSVGPath('M0 0 L40 0 L40 40 L0 40 Z', 'NONZERO')
    const node = vector(square, shapeTrack(triangle(0), triangle(20)))
    expect(animatedLayer(node, layerMotionAt(node, 0.5)).fields.vectorNetwork).toBeUndefined()
  })

  test('a file keeps each shape whole and reads it back onto the path', () => {
    const track = shapeTrack(triangle(0), triangle(20))
    const own = triangle(0)
    const data = expectDefined(shapeTrackData(track))
    const read = expectDefined(shapeTrackOfData(data, own))
    expect(read.keyframes[1].value).toMatchObject({
      type: 'PATH',
      value: {
        vertices: triangle(20).vertices.map(({ x, y }) => expect.objectContaining({ x, y })),
        regions: own.regions
      }
    })
  })

  test('a track whose shapes no longer fit the path is kept, and the path stays as it is', () => {
    const track = shapeTrack(triangle(0), triangle(20))
    const edited = parseSVGPath('M0 0 L40 0 L40 40 L0 40 Z', 'NONZERO')
    const data = expectDefined(shapeTrackData(track))
    const read = expectDefined(shapeTrackOfData(data, edited))
    expect(read.keyframes).toHaveLength(2)
    expect(
      animatedLayer(vector(edited, read), layerMotionAt(vector(edited, read), 0.5)).fields
    ).not.toHaveProperty('vectorNetwork')
    // A keyframe whose segments name points it does not have describes no path.
    const broken = { ...data, keyframes: [{ ...data.keyframes[0], segments: [0, 9, 0, 0, 0, 0] }] }
    expect(shapeTrackOfData(broken, edited)).toBeNull()
  })

  test('a file names an easing variable as the file does', () => {
    const track = shapeTrack(triangle(0), triangle(20))
    track.keyframes[1] = { ...track.keyframes[1], easingVariableId: 'var:local' }
    const data = expectDefined(shapeTrackData(track, (id) => (id === 'var:local' ? '1:2' : id)))
    expect(data.keyframes[1]?.easingVariableId).toBe('1:2')
  })

  test('JSX takes a shape as valid path data only', () => {
    const graph = new SceneGraph()
    expect(() => keyframeTracksFromSpec(graph, { shape: [{ time: 0, value: 'M0 0 L' }] })).toThrow(
      'invalid path data'
    )
    expect(() => keyframeTracksFromSpec(graph, { shape: [{ time: 0, value: 3 }] })).toThrow(
      'takes SVG path data'
    )
    expect(() => keyframeTracksFromSpec(graph, { shape: [{ time: 0, value: true }] })).toThrow(
      'takes SVG path data'
    )
  })

  test('JSX writes a shape as SVG path data, both ways', () => {
    const graph = new SceneGraph()
    const tracks = keyframeTracksFromSpec(graph, {
      shape: [
        { time: 0, value: 'M0 40 L20 0 L40 40 Z' },
        { time: 1, value: 'M0 40 L20 20 L40 40 Z' }
      ]
    })
    const value = tracks[SHAPE_ADDRESS].keyframes[1].value
    expect(value.type === 'PATH' && value.value.vertices[1]).toMatchObject({ x: 20, y: 20 })
    const spec = keyframeTracksToSpec(graph, tracks)
    expect(keyframeTracksFromSpec(graph, spec)[SHAPE_ADDRESS].keyframes[1].value).toEqual(value)
  })
})
