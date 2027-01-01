import { beforeAll, expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'
import { recordsOf } from '#core-tests/helpers/fig/patch'
import { maxBy } from 'es-toolkit'
import { deflateSync, inflateSync } from 'fflate'

import { buildFigmaClipboardHTML, importClipboardNodes } from '@open-pencil/core/clipboard'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import {
  getSchemaBytes,
  initCodec,
  type Effect,
  type VariableDataEntry
} from '@open-pencil/kiwi/fig/codec'
import { decodeBinarySchema, encodeBinarySchema } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { layerNamed } from '@open-pencil/test-support/traversal'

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
  ...Object.fromEntries(
    ['rotation', 'rotationX', 'rotationY', 'rotationZ', 'translationZ'].map((field, index) => [
      `motion/${field}`,
      {
        operation: field === 'rotation' ? 'OFFSET' : 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 10 * index }, easing: easingPreset('LINEAR') },
          { time: 1, value: { type: 'FLOAT', value: -72.5 }, easing: easingPreset('LINEAR') }
        ]
      } satisfies KeyframeTrack
    ])
  ),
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

test('a saved file keeps its layers’ keyframes and its frames’ timelines', async () => {
  const { graph } = scene()
  const bytes = (await exportFigFile(graph)).slice().buffer as ArrayBuffer
  const reopened = await parseFigFile(bytes, { populate: 'all' })
  expect(layerNamed(reopened, 'Box').keyframeTracks).toEqual(TRACKS)
  expect(layerNamed(reopened, 'Scene').timeline).toEqual({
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
  expect(layerNamed(target, 'Box').keyframeTracks).toEqual(TRACKS)
})

test('a file saved before Figma Motion takes its tracks with a schema that can write them', async () => {
  const { graph } = scene()
  // The document's schema has no keyframe records, as one saved before Figma Motion.
  const schema = decodeBinarySchema(getSchemaBytes())
  for (const definition of schema.definitions)
    if (definition.name === 'NodeType')
      definition.fields = definition.fields.filter((field) => !field.name.startsWith('KEYFRAME'))
  // It also has a field OpenPencil's lacks, which its records may hold.
  const nodeChange = expectDefined(schema.definitions.find((d) => d.name === 'NodeChange'))
  const fileOnly = {
    ...expectDefined(nodeChange.fields.find((field) => field.type === 'string')),
    name: 'fileOnlyNote',
    value: expectDefined(maxBy(nodeChange.fields, (field) => field.value)).value + 1
  }
  nodeChange.fields.push(fileOnly)
  graph.figSchemaDeflated = deflateSync(encodeBinarySchema(schema))
  const bytes = (await exportFigFile(graph)).slice().buffer as ArrayBuffer
  const reopened = await parseFigFile(bytes, { populate: 'all' })
  expect(layerNamed(reopened, 'Box').keyframeTracks).toEqual(TRACKS)
  const saved = decodeBinarySchema(inflateSync(expectDefined(reopened.figSchemaDeflated)))
  const savedNodeChange = saved.definitions.find((definition) => definition.name === 'NodeChange')
  expect(savedNodeChange?.fields.find((field) => field.name === 'fileOnlyNote')?.value).toBe(
    fileOnly.value
  )
})

/** How many `KEYFRAME` expressions the layers' records in a saved file hold. */
function keyframeExpressions(bytes: Uint8Array): number {
  let count = 0
  for (const record of recordsOf(bytes).values()) {
    if (record.type === 'KEYFRAME' || record.type === 'KEYFRAME_TRACK') continue
    const text = JSON.stringify(record, (_, value: unknown) =>
      typeof value === 'bigint' ? String(value) : value
    )
    count += text.split('"expressionFunction":"KEYFRAME"').length - 1
  }
  return count
}

test('a saved file names each track once, and a removed track nowhere', async () => {
  const { graph } = scene()
  // Each track wraps its field once, though the reopened file kept its expressions.
  const count = Object.keys(layerNamed(graph, 'Box').keyframeTracks).length
  const reopened = await reopenFig(graph, { populate: 'all' })
  const twice = await exportFigFile(reopened)
  expect(keyframeExpressions(twice)).toBe(count)
  const box = layerNamed(reopened, 'Box')
  const { 'fills/0/color': _removed, ...kept } = box.keyframeTracks
  reopened.updateNode(box.id, { keyframeTracks: kept })
  const saved = await exportFigFile(reopened)
  expect(keyframeExpressions(saved)).toBe(count - 1)
  const again = await parseFigFile(saved.slice().buffer, { populate: 'all' })
  expect(Object.keys(layerNamed(again, 'Box').keyframeTracks).toSorted()).toEqual(
    Object.keys(kept).toSorted()
  )
})

/** A saved glass effect with the splay fields its record type leaves out. */
type SavedGlass = Effect & { splay?: number; splayVar?: VariableDataEntry }

/** The static value a saved record's `splayVar` expression holds beneath its track. */
function savedSplay(bytes: Uint8Array): unknown {
  for (const record of recordsOf(bytes).values()) {
    const effect = record.effects?.[0] as SavedGlass | undefined
    const base = effect?.splayVar?.value?.expressionValue?.expressionArguments?.[0]
    if (base) return base.value?.floatValue
  }
  return undefined
}

test('a rewritten effect field the layer keeps nowhere keeps the static value its file gave', async () => {
  const graph = new SceneGraph()
  graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Glass',
    width: 80,
    height: 80,
    effects: [
      {
        type: 'GLASS',
        color: { r: 0, g: 0, b: 0, a: 1 },
        offset: { x: 0, y: 0 },
        radius: 6,
        spread: 0,
        visible: true,
        glass: {
          refraction: 0.75,
          depth: 22,
          lightAngle: 33,
          lightIntensity: 0.5,
          dispersion: 0.25
        }
      }
    ],
    keyframeTracks: {
      'effects/0/splay': {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 2 }, easing: easingPreset('LINEAR') },
          { time: 1, value: { type: 'FLOAT', value: 4 }, easing: easingPreset('LINEAR') }
        ]
      }
    }
  })
  // A file whose glass keeps its splay of 9 only beneath the track, as the expression's argument.
  const parsed = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  for (const record of parsed.nodeChanges) {
    const effect = record.effects?.[0] as SavedGlass | undefined
    const base = effect?.splayVar?.value?.expressionValue?.expressionArguments?.[0]
    if (!effect || !base?.value) continue
    base.value.floatValue = 9
    delete effect.splay
  }
  const opened = await parseFigFile(encodeArchive(parsed).slice().buffer, { populate: 'all' })
  // An edit makes the save write the layer afresh rather than copy its record.
  opened.updateNode(layerNamed(opened, 'Glass').id, { name: 'Lens' })
  expect(savedSplay(await exportFigFile(opened))).toBe(9)
})
