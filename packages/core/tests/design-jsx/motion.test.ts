import { describe, expect, test } from 'bun:test'

import { renderJSX } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { SHAPE_ADDRESS } from '@open-pencil/scene-graph/motion'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

interface LayerMotion {
  name: string
  keyframeTracks: SceneNode['keyframeTracks']
  motionPresets: SceneNode['motionPresets']
  timeline: SceneNode['timeline']
  children: LayerMotion[]
}

/** The motion a layer and its children keep, by name, to compare a render with its round trip. */
function motionOf(graph: SceneGraph, id: string): LayerMotion {
  const node = getNodeOrThrow(graph, id)
  const own = {
    keyframeTracks: node.keyframeTracks,
    motionPresets: node.motionPresets,
    timeline: node.timeline
  }
  const children = node.childIds.map((child) => motionOf(graph, child))
  return { name: node.name, ...own, children }
}

const HERO = `
  <Frame name="Hero" w={480} h={320} timeline={{ duration: 3, loop: false }}>
    <Rectangle
      name="Card"
      w={120}
      h={80}
      bg="#3366FF"
      keyframes={{
        opacity: [{ time: 0, value: 0 }, { time: 0.6, value: 1, easing: "ease-out" }],
        translationX: [{ time: 0, value: -40 }, { time: 0.6, value: 0, easing: "OUT_BACK_CUBIC" }],
        "fills/0/color": [{ time: 0, value: "#3366FF" }, { time: 1, value: "#FF6633" }],
        scale: { operation: "set", keyframes: [{ time: 0, value: { x: 0.5, y: 0.5 } }, { time: 1, value: { x: 1, y: 1 } }] }
      }}
    />
    <Ellipse name="Dot" w={60} h={60} presets={[{ kind: "rotation", offset: 0.4, settings: { duration: 0.8 } }]} />
  </Frame>
`

describe('motion in design JSX', () => {
  test('keyframes, presets, and a timeline render onto layers', async () => {
    const graph = new SceneGraph()
    const [hero] = await renderJSX(graph, HERO)
    const frame = getNodeOrThrow(graph, hero.id)
    expect(frame.timeline).toEqual({ duration: 3, autoplay: true, loop: false, muted: false })
    const card = getNodeOrThrow(graph, frame.childIds[0] ?? '')
    expect(Object.keys(card.keyframeTracks).sort()).toEqual([
      'fills/0/color',
      'motion/scale',
      'motion/translationX',
      'opacity'
    ])
    expect(card.keyframeTracks['motion/translationX']?.operation).toBe('OFFSET')
    expect(card.keyframeTracks['motion/scale']?.operation).toBe('SET')
    expect(card.keyframeTracks.opacity?.keyframes[1]?.easing.easing).toBe('OUT_CUBIC')
    const dot = getNodeOrThrow(graph, frame.childIds[1] ?? '')
    expect(dot.motionPresets).toEqual([
      { kind: 'rotation', offset: 0.4, settings: { duration: 0.8 } }
    ])
  })

  test('export writes the motion back as the same props', async () => {
    const graph = new SceneGraph()
    const [first] = await renderJSX(graph, HERO)
    const code = sceneNodeToJSX(first.id, graph)
    expect(code).toContain('timeline={{ duration: 3, loop: false }}')
    expect(code).toContain('operation: "set"')
    const [second] = await renderJSX(graph, code)
    expect(motionOf(graph, second.id)).toEqual(motionOf(graph, first.id))
  })

  test('a vector changes shape by SVG path data, and exports it back', async () => {
    const graph = new SceneGraph()
    const [frame] = await renderJSX(
      graph,
      `<Frame name="Stage" w={80} h={80} timeline={{ duration: 1 }}>
        <Vector name="Peak" w={40} h={40} d="M0 40 L20 0 L40 40 Z" bg="#3366FF" keyframes={{
          shape: [{ time: 0, value: "M0 40 L20 0 L40 40 Z" }, { time: 1, value: "M0 40 L20 30 L40 40 Z" }]
        }} />
      </Frame>`
    )
    const peak = getNodeOrThrow(graph, getNodeOrThrow(graph, frame.id).childIds[0] ?? '')
    const end = peak.keyframeTracks[SHAPE_ADDRESS].keyframes[1].value
    // The keyframes are drawn in the layer's box as its own path is.
    expect(end.type === 'PATH' && end.value.vertices).toEqual(
      expectDefined(peak.vectorNetwork).vertices.map((vertex, index) =>
        expect.objectContaining({ x: vertex.x, y: index === 1 ? 30 : vertex.y })
      )
    )
    const again = new SceneGraph()
    const [copy] = await renderJSX(again, sceneNodeToJSX(frame.id, graph))
    expect(motionOf(again, copy.id)).toEqual(motionOf(graph, frame.id))
  })

  test('a keyframe follows an Easing variable by name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Motion')
    graph.createVariable('Ease/Out', 'EASING', collection.id, {
      easing: 'CUSTOM_CUBIC',
      bezier: { x1: 0.2, y1: 0, x2: 0, y2: 1 }
    })
    const [first] = await renderJSX(
      graph,
      `<Rectangle w={10} h={10} keyframes={{ opacity: [{ time: 0, value: 0 }, { time: 1, value: 1, easing: { variable: "Ease/Out" } }] }} />`
    )
    const keyframe = getNodeOrThrow(graph, first.id).keyframeTracks.opacity?.keyframes[1]
    expect(keyframe?.easingVariableId).toBeDefined()
    expect(keyframe?.easing.bezier).toEqual({ x1: 0.2, y1: 0, x2: 0, y2: 1 })
    expect(sceneNodeToJSX(first.id, graph)).toContain('easing: { variable: "Ease/Out" }')
  })

  test('a field keyframes cannot animate is reported', async () => {
    const graph = new SceneGraph()
    expect(
      renderJSX(graph, `<Rectangle keyframes={{ name: [{ time: 0, value: 1 }] }} />`)
    ).rejects.toThrow('"name" is not a field keyframes animate')
  })
})
