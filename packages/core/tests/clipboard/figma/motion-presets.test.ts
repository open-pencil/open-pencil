import { beforeAll, expect, test } from 'bun:test'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { MotionPreset } from '@open-pencil/scene-graph/motion'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

/** A keyframe record's number. */
const floatOf = (keyframe: NodeChange) =>
  (keyframe.keyframeValue as { value?: { floatValue?: number } } | undefined)?.value?.floatValue

interface TrackParameter {
  type: string
  value?: {
    animationPreset?: { animationPresetId?: { guid: GUID }; keyframeTrackId?: { guid: GUID } }
  }
}

/** The tracks a field's `KEYFRAME` expression names. */
function parametersOf(data: unknown): TrackParameter[] | undefined {
  const argument = (
    data as { value?: { expressionValue?: { expressionArguments?: { value?: unknown }[] } } }
  ).value?.expressionValue?.expressionArguments?.[1]
  return (argument?.value as { keyframeTrackParameterValue?: { parameters?: TrackParameter[] } })
    ?.keyframeTrackParameterValue?.parameters
}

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

const key = (record: NodeChange) => `${record.guid?.sessionID}:${record.guid?.localID}`
const under = (records: NodeChange[], parent: NodeChange) =>
  records.filter(
    (record) =>
      record.parentIndex &&
      `${record.parentIndex.guid.sessionID}:${record.parentIndex.guid.localID}` === key(parent)
  )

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
  const [track, ...others] = under(nodes, instance)
  expect(others).toEqual([])
  expect(track.keyframeOperation).toBe('OFFSET')
  const keyframes = under(nodes, track).map((keyframe) => [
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
