import { beforeAll, describe, expect, test } from 'bun:test'

import { buildDemoMotion } from '#demo/motion/build'
import { MOTION_ANIMATIONS, MOTION_PAGE, MOTION_SCENES } from '#demo/motion/names'

import { populateAllFigPages, readFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isLottieModified, readLottie } from '@open-pencil/scene-graph/lottie'

let graph: SceneGraph

beforeAll(async () => {
  // The .fig the gallery publishes.
  graph = await readFigFile(new File([(await buildDemoMotion()).slice()], 'Lumen motion.fig'))
  populateAllFigPages(graph)
})

/** Every layer under `id`, depth first. */
function layersUnder(id: string): SceneNode[] {
  return graph.getChildren(id).flatMap((child) => [child, ...layersUnder(child.id)])
}

/**
 * The layer named `name`, outside the imported animations, whose layers keep the names they
 * were exported with.
 */
function named(name: string): SceneNode {
  const [page] = graph.getPages()
  const node = layersUnder(page.id).find(
    (layer) =>
      layer.name === name &&
      !graph.closest(layer.parentId ?? '', (above) => readLottie(above) !== null)
  )
  if (!node) throw new Error(`The motion example has no "${name}"`)
  return node
}

describe('demo motion', () => {
  test('is a design file of one page holding every scene', () => {
    expect(graph.documentKind).toBe('design')
    const pages = graph.getPages()
    expect(pages.map((page) => page.name)).toEqual([MOTION_PAGE])
    for (const scene of Object.values(MOTION_SCENES)) named(scene)
  })

  test('plays each screen and board on a looping timeline of its own', () => {
    for (const name of [
      MOTION_SCENES.nowPlaying,
      MOTION_SCENES.landing,
      MOTION_SCENES.isometric,
      MOTION_SCENES.interactions,
      MOTION_SCENES.shapes,
      MOTION_SCENES.ringsCard
    ])
      expect(named(name).timeline?.loop).toBe(true)
  })

  test('lays the screens on an isometric stack, turned and skewed, dropping in one by one', () => {
    const slabs = graph.getChildren(named(MOTION_SCENES.isometric).id).filter((layer) => layer.skew)
    expect(slabs.map((slab) => slab.name)).toEqual([
      MOTION_SCENES.tuning,
      MOTION_SCENES.concerts,
      MOTION_SCENES.nowPlaying
    ])
    for (const slab of slabs) {
      // The file keeps the angles as a matrix, so they come back to within float precision.
      expect(slab.rotation).toBeCloseTo(30)
      expect(slab.skew).toBeCloseTo(-30)
      expect(slab.motionPresets.map((preset) => preset.kind)).toEqual(['position', 'opacity'])
    }
  })

  test('morphs paths with shape keyframes', () => {
    const shapes = layersUnder(named(MOTION_SCENES.shapes).id)
    expect(shapes.filter((layer) => layer.keyframeTracks?.shape).length).toBe(3)
  })

  test('holds three Lottie animations, the recoloured heart the only one changed', () => {
    const like = named(MOTION_ANIMATIONS.like)
    const pin = named(MOTION_ANIMATIONS.pin)
    const rings = named(MOTION_ANIMATIONS.rings)
    for (const frame of [like, pin, rings]) expect(readLottie(frame)).not.toBeNull()
    expect(isLottieModified(graph, like)).toBe(true)
    expect(isLottieModified(graph, pin)).toBe(false)
    expect(isLottieModified(graph, rings)).toBe(false)
  })

  test('plays the rings in the Tuning screen as the Lottie file they export to', () => {
    const rings = named(MOTION_ANIMATIONS.rings)
    expect(graph.isDescendant(rings.id, named(MOTION_SCENES.tuning).id)).toBe(true)
    const keyed = named(MOTION_SCENES.rings)
    expect([rings.width, rings.height]).toEqual([keyed.width, keyed.height])
    // The whole three-second loop, which the card the rings are keyed in plays them on.
    expect(named(MOTION_SCENES.ringsCard).timeline?.duration).toBe(3)
    expect(rings.timeline?.duration).toBe(3)
    // And plays on the Tuning screen, as long as it.
    expect(named(MOTION_SCENES.tuning).timeline).toMatchObject({ duration: 3, loop: true })
  })

  test('loops the venue pin over its whole length on the Concerts screen', () => {
    const pin = named(MOTION_ANIMATIONS.pin)
    expect(pin.timeline?.duration).toBeGreaterThan(2)
    expect(named(MOTION_SCENES.concerts).timeline).toMatchObject({
      duration: pin.timeline?.duration,
      loop: true
    })
  })

  test('lists each animation in the handoff', () => {
    const rows = graph.getChildren(named(MOTION_SCENES.handoff).id).map((layer) => layer.name)
    expect(rows).toEqual(
      expect.arrayContaining(
        [MOTION_ANIMATIONS.like, MOTION_ANIMATIONS.pin, MOTION_SCENES.rings].map(
          (name) => `${name} row`
        )
      )
    )
  })
})
