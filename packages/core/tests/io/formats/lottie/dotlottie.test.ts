import { describe, expect, test } from 'bun:test'

import {
  expectDrawnAlike,
  lottieOf,
  lottieSpecErrors,
  mismatch,
  newFrame,
  shadedPNG,
  solid,
  float,
  track
} from '#core-tests/helpers/lottie'
import { strFromU8, unzipSync } from 'fflate'

import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'

import { IORegistry, BUILTIN_IO_FORMATS } from '#core/io'
import { DOTLOTTIE_ANIMATION_ID, dotLottieArchive, type LottieAsset } from '#core/io/formats/lottie'

/** A frame with a picture in it, which an archive keeps as its own file. */
async function framedPicture() {
  const graph = new SceneGraph()
  const bytes = await shadedPNG(40, 20)
  const hash = computeImageHash(bytes)
  graph.images.set(hash, bytes)
  const frame = newFrame(graph)
  const image: Fill = {
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    imageHash: hash,
    imageScaleMode: 'FILL'
  }
  graph.createNode('RECTANGLE', frame.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 40,
    cornerRadius: 8,
    fills: [solid(0.9, 0.9, 0.9), image],
    keyframeTracks: { 'motion/rotation': track(float(0), float(-45)) }
  })
  return { graph, frame, bytes }
}

describe('dotLottie', () => {
  test('an archive holds a version 2 manifest, the animation, and its pictures as files', async () => {
    const { graph, frame, bytes } = await framedPicture()
    const { animation } = await lottieOf(graph, frame.id)
    const files = unzipSync(dotLottieArchive(animation))
    expect(JSON.parse(strFromU8(files['manifest.json']))).toEqual({
      version: '2',
      generator: 'OpenPencil',
      animations: [{ id: DOTLOTTIE_ANIMATION_ID }]
    })
    const pictures = Object.keys(files).filter((path) => path.startsWith('i/'))
    expect(pictures).toHaveLength(1)
    const [path] = pictures
    expect([...files[path]]).toEqual([...bytes])
    // Only the picture moved out, named by its file: the rest is the animation as Lottie JSON
    // writes it, which the Lottie schema still accepts.
    const inside: unknown = JSON.parse(strFromU8(files[`a/${DOTLOTTIE_ANIMATION_ID}.json`]))
    const named = animation.assets.map((asset): LottieAsset =>
      'p' in asset ? { ...asset, u: '/i/', p: path.slice('i/'.length), e: 0 } : asset
    )
    expect(inside).toEqual({ ...animation, assets: named })
    expect(lottieSpecErrors({ ...animation, assets: named })).toEqual([])
  })

  test('the dotLottie player draws the archive, pictures and all, as the canvas does', async () => {
    const { graph, frame } = await framedPicture()
    expectDrawnAlike(await mismatch(graph, frame.id, [0, 0.5, 1], { archive: true }), {
      // The player softens a turned picture's edge twice, as it does in Lottie JSON.
      dotLottie: 0.01
    })
  })

  test('the dotLottie format exports a layer as a .lottie archive', async () => {
    const graph = new SceneGraph()
    const frame = newFrame(graph)
    graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [solid(0, 0, 0)] })
    const io = new IORegistry(BUILTIN_IO_FORMATS)
    const result = await io.exportContent('dotlottie', {
      graph,
      target: { scope: 'node', nodeId: frame.id }
    })
    expect(result).toMatchObject({
      format: 'dotlottie',
      extension: 'lottie',
      mimeType: 'application/zip+dotlottie'
    })
    expect(result.data).toBeInstanceOf(Uint8Array)
    const files = unzipSync(result.data as Uint8Array)
    expect(JSON.parse(strFromU8(files[`a/${DOTLOTTIE_ANIMATION_ID}.json`]))).toMatchObject({
      w: 120,
      h: 80
    })
  })
})
