import { beforeAll, expect, test } from 'bun:test'

import { childrenOf, floatOf, parametersOf, recordKey } from '#core-tests/helpers/fig/motion'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { MotionPreset } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

const ROTATE_IN: MotionPreset = {
  kind: 'rotation',
  settings: { amount: 90, duration: 0.4, easing: easingPreset('LINEAR') },
  offset: 0.3
}

async function copied(presets: MotionPreset[]) {
  const graph = new SceneGraph()
  const box = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Box',
    width: 40,
    height: 40,
    motionPresets: presets
  })
  return expectDefined(
    await parseFigmaClipboard(expectDefined(await buildFigmaClipboardHTML([box], graph)))
  )
}

// Figma plays a pasted preset from the keyframe tracks below its instance and shows its settings
// from the definition beside it (live paste, 2026-12-01).
test('a copied preset brings its instance, its definition, and the tracks Figma plays', async () => {
  const { nodes } = await copied([ROTATE_IN])
  const instance = expectDefined(
    nodes.find((record) => record.type === 'ANIMATION_PRESET_INSTANCE')
  )
  expect(instance).toMatchObject({ name: 'motion.preset_name.rotation', timelineOffset: 300_000n })
  const definitions = nodes.filter((record) => record.type === 'CODE_COMPONENT')
  expect(definitions.map((record) => record.name)).toEqual(['motion.preset_name.rotation'])
  // One track turning the layer from a quarter turn the other way round, in radians, to rest.
  const [track, ...others] = childrenOf(nodes, instance)
  expect(others).toEqual([])
  expect(track.keyframeOperation).toBe('OFFSET')
  const keyframes = childrenOf(nodes, track).map((keyframe) => [
    Number(keyframe.timelinePosition ?? 0n) / 1e6,
    floatOf(keyframe)
  ])
  expect(keyframes).toEqual([
    [0, expect.closeTo(-Math.PI / 2, 5)],
    [0.4, 0]
  ])
  // The layer binds its turn to that track of the instance, which is how Figma knows what it moves.
  const layer = expectDefined(nodes.find((record) => record.name === 'Box'))
  const [entry] = layer.parameterConsumptionMap?.entries ?? []
  expect(entry.variableField).toBe('MOTION_ROTATION')
  expect(parametersOf(entry.variableData)).toEqual([
    {
      type: 'ANIMATION_PRESET',
      value: {
        animationPreset: {
          animationPresetId: { guid: expectDefined(instance.guid) },
          keyframeTrackId: { guid: expectDefined(track.guid) }
        }
      }
    }
  ])
})

test('a pasted preset applies as it was copied, with one definition for each kind', async () => {
  const fade: MotionPreset = {
    kind: 'opacity',
    settings: { type: 'fadeOut', amount: 20 },
    offset: 0
  }
  const parsed = await copied([ROTATE_IN, fade, { ...fade, offset: 1 }])
  expect(parsed.nodes.filter((record) => record.type === 'CODE_COMPONENT')).toHaveLength(2)
  const target = new SceneGraph()
  const [id] = importClipboardNodes(
    parsed.nodes,
    target,
    target.getPages()[0].id,
    0,
    0,
    parsed.blobs
  )
  const presets = expectDefined(target.getNode(id)).motionPresets
  expect(presets.map(({ kind, offset }) => ({ kind, offset }))).toEqual([
    { kind: 'rotation', offset: 0.3 },
    { kind: 'opacity', offset: 0 },
    { kind: 'opacity', offset: 1 }
  ])
  expect(presets[0].settings).toMatchObject({ amount: 90, duration: 0.4, type: 'rotateIn' })
  expect(presets[1].settings).toMatchObject({ type: 'fadeOut', amount: 20 })
})

// As Figma writes a text stagger with every effect on, turning in and out (2026-12-02 capture).
test.each([
  [
    'in',
    [
      ['MOTION_TRANSLATION_X', 0, 0],
      ['MOTION_TRANSLATION_Y', -40, 0],
      ['MOTION_ROTATION', -Math.PI, 0],
      ['MOTION_SCALE_X', 1.2, 1],
      ['MOTION_SCALE_Y', 1.2, 1],
      ['OPACITY', 0, 1],
      [null, 20, 0]
    ]
  ],
  [
    'out',
    [
      ['MOTION_TRANSLATION_X', 0, 0],
      ['MOTION_TRANSLATION_Y', 0, -40],
      ['MOTION_ROTATION', 0, Math.PI],
      ['MOTION_SCALE_X', 1, 1.2],
      ['MOTION_SCALE_Y', 1, 1.2],
      ['OPACITY', 1, 0],
      [null, 0, 20]
    ]
  ]
] as const)(
  'a text stagger turning %s writes a whole-text track for each effect',
  async (direction, expected) => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      name: 'Box',
      text: 'HH',
      motionPresets: [
        {
          kind: 'text_stagger',
          settings: {
            animationDirection: direction,
            rotationEnabled: true,
            scaleEnabled: true,
            opacityEnabled: true,
            blurEnabled: true
          },
          offset: 0
        }
      ]
    })
    const { nodes } = expectDefined(
      await parseFigmaClipboard(expectDefined(await buildFigmaClipboardHTML([text], graph)))
    )
    const layer = expectDefined(nodes.find((record) => record.name === 'Box'))
    const fieldOf = new Map(
      (layer.parameterConsumptionMap?.entries ?? []).flatMap((entry) =>
        (parametersOf(entry.variableData) ?? []).map((parameter) => [
          recordKey({ guid: parameter.value?.animationPreset?.keyframeTrackId?.guid }),
          entry.variableField
        ])
      )
    )
    const instance = expectDefined(
      nodes.find((record) => record.type === 'ANIMATION_PRESET_INSTANCE')
    )
    const tracks = childrenOf(nodes, instance).map((track) => {
      const [from, to] = childrenOf(nodes, track).map(floatOf)
      return [fieldOf.get(recordKey(track)) ?? null, from, to]
    })
    expect(tracks).toEqual(
      expected.map(([field, from, to]) => [field, expect.closeTo(from, 5), expect.closeTo(to, 5)])
    )
  }
)
