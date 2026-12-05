import { describe, expect, test } from 'bun:test'

import { layerComponents, type DesignElement } from '#dom-css/export'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { fileText } from '@open-pencil/test-support/dom-css'

const at = (time: number, value: number, easing = easingPreset('LINEAR')): Keyframe => ({
  time,
  value: { type: 'FLOAT', value },
  easing
})
const fill = [
  { type: 'SOLID' as const, color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
]

/** A 2 s looping hero whose card fades in, slides, and turns, and whose dot is turned at rest. */
function hero(graph: SceneGraph) {
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Hero',
    width: 480,
    height: 320,
    fills: fill
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    width: 120,
    height: 80,
    fills: fill,
    keyframeTracks: {
      opacity: { operation: 'SET', keyframes: [at(0, 0), at(0.5, 1, easingPreset('OUT_CUBIC'))] },
      'motion/translationX': { operation: 'OFFSET', keyframes: [at(0, -40), at(1, 0)] },
      'motion/rotation': { operation: 'OFFSET', keyframes: [at(0, 0), at(1, -90)] }
    }
  })
  graph.createNode('ELLIPSE', frame.id, {
    name: 'Dot',
    rotation: 15,
    width: 40,
    height: 40,
    fills: fill,
    keyframeTracks: {
      'motion/translationY': { operation: 'OFFSET', keyframes: [at(0, 0), at(2, 20)] }
    }
  })
  return frame
}

describe('motion in components', () => {
  test('React plays a layer motion with Motion elements on the frame timeline', async () => {
    const graph = new SceneGraph()
    const [react] = await layerComponents(graph, [hero(graph).id], 'react')
    const code = fileText(react?.files ?? [], 'Hero.tsx')
    expect(code).toContain('import { motion, type HTMLMotionProps } from "motion/react"')
    // Each layer's motion is a constant beside the component, which its element takes whole.
    expect(code).toContain('<motion.div className={styles.hero__card} {...heroCardMotion} />')
    expect(code).toContain('} satisfies HTMLMotionProps<"div">')
    expect(code).toContain('<motion.div')
    expect(code).toContain('opacity: [0, 1, 1]')
    expect(code).toContain('x: [-40, 0, 0]')
    // Figma's counterclockwise turn is a clockwise `rotate`.
    expect(code).toContain('rotate: [0, 90, 90]')
    expect(code).toContain('ease: [[0, 0, 0.58, 1], "linear"]')
    expect(code).toContain('repeat: Infinity')
    // A layer turned at rest keeps its turn under Motion's transform.
    expect(code).toContain('style: { rotate: 15 }')
    const css = fileText(react?.files ?? [], 'Hero.module.css')
    expect(css).not.toContain('animation')
    expect(css).not.toContain('rotate(15deg)')
  })

  test('Vue plays it with motion-v', async () => {
    const graph = new SceneGraph()
    const [vue] = await layerComponents(graph, [hero(graph).id], 'vue')
    const sfc = fileText(vue?.files ?? [], 'Hero.vue')
    expect(sfc).toContain("import { motion, type MotionProps } from 'motion-v'")
    expect(sfc).toContain('<motion.div class="hero__card" v-bind="heroCardMotion" />')
    expect(sfc).toContain('<motion.div')
    expect(sfc).toContain('opacity: [0, 1, 1]')
    expect(sfc).toContain('style: { rotate: 15 }')
  })

  test('a timeline that waits to be started stays at its start', async () => {
    const graph = new SceneGraph()
    const frame = hero(graph)
    graph.updateNode(frame.id, {
      timeline: { duration: 2, autoplay: false, loop: true, muted: false }
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    const code = fileText(react?.files ?? [], 'Hero.tsx')
    expect(code).not.toContain('animate:')
    expect(code).toContain('initial: {')
    expect(code).toContain('opacity: 0')
  })

  test('a hold right before the next keyframe keeps the times in order', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Blink',
      width: 10,
      height: 10
    })
    const hold = { easing: 'HOLD' as const }
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Dot',
      width: 4,
      height: 4,
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            at(0, 1),
            { time: 0.0001, value: { type: 'FLOAT', value: 0 }, easing: hold },
            { time: 0.00015, value: { type: 'FLOAT', value: 1 }, easing: hold }
          ]
        }
      }
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    // The dot's opacity is the only value, so its times are the first written.
    const times = /times: \[([^\]]*)\]/.exec(fileText(react?.files ?? [], 'Blink.tsx'))?.[1]
    expect(times).toBeDefined()
    const values = (times ?? '').split(',').map(Number)
    // Three keyframes and the end of the timeline, each hold adding a stop before its jump.
    expect(values).toHaveLength(6)
    expect(values).toEqual(values.toSorted((a, b) => a - b))
  })

  test("a turned root keeps the caller's style and its own turn", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Spinner',
      rotation: 10,
      width: 20,
      height: 20,
      keyframeTracks: { opacity: { operation: 'SET', keyframes: [at(0, 0), at(1, 1)] } }
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    const code = fileText(react?.files ?? [], 'Spinner.tsx')
    expect(code).toContain('style={{ ...props.style, ...spinnerMotion.style }}')
  })

  test('a spring between keyframes is an easing function, not samples', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Pop',
      width: 100,
      height: 100
    })
    graph.createNode('RECTANGLE', frame.id, {
      name: 'Dot',
      width: 10,
      height: 10,
      keyframeTracks: {
        'motion/translationY': {
          operation: 'OFFSET',
          keyframes: [at(0, 40), at(1, 0, easingPreset('GENTLE_SPRING'))]
        }
      }
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    const code = fileText(react?.files ?? [], 'Pop.tsx')
    expect(code).toContain('y: [40, 0, 0]')
    expect(code).toMatch(/ease: \[\s*\(t\) => t >= 1\s*\?\s*1\s*:\s*1 - Math\.exp/)
  })

  test("a line's trim plays as its drawing's dashes, its SVG attributes in React's case", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Rule',
      width: 100,
      height: 10
    })
    graph.createNode('LINE', frame.id, {
      name: 'Line',
      width: 100,
      height: 0,
      strokes: [{ ...fill[0], weight: 2, align: 'CENTER' }],
      keyframeTracks: { 'motion/trimEnd': { operation: 'SET', keyframes: [at(0, 0), at(2, 1)] } }
    })
    const drawn: DesignElement = {
      type: 'element',
      tagName: 'svg',
      attrs: {},
      children: [
        {
          type: 'element',
          tagName: 'line',
          attrs: { x2: '100', stroke: '#ffffff', 'stroke-width': '2' },
          children: []
        }
      ]
    }
    const [react] = await layerComponents(graph, [frame.id], 'react', {
      vectorElement: () => structuredClone(drawn)
    })
    const code = fileText(react?.files ?? [], 'Rule.tsx')
    expect(code).toContain('strokeDasharray: ["0 0 0 1", "0 0 1 0"]')
    expect(code).toContain('<motion.svg')
    expect(code).toContain('strokeWidth="2"')
    expect(code).toContain('pathLength="1"')
    // No CSS animation is left naming keyframes a component does not write.
    expect(fileText(react?.files ?? [], 'Rule.module.css')).not.toContain('animation')
  })

  test("a text stagger's pieces each play their step with what the stagger changes", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Title',
      width: 200,
      height: 40
    })
    graph.createNode('TEXT', frame.id, {
      name: 'Words',
      text: 'Hi there',
      width: 200,
      height: 30,
      motionPresets: [
        {
          kind: 'text_stagger',
          offset: 0,
          settings: {
            textDelayGrouping: 'WORD',
            opacityEnabled: true,
            duration: 1,
            easing: easingPreset('OUT_CUBIC')
          }
        }
      ]
    })
    const [vue] = await layerComponents(graph, [frame.id], 'vue')
    const code = fileText(vue?.files ?? [], 'Title.vue')
    expect(code.match(/<motion\.span/g)).toHaveLength(2)
    expect(code).toContain('opacity: [0, 0, 1, 1]')
    // What the stagger leaves as drawn is not animated.
    expect(code).not.toContain('rotate: [0, 0, 0, 0]')
    expect(code).toContain("ease: ['linear', [0, 0, 0.58, 1], 'linear']")
  })

  test("a piece the timeline ends before holds its stagger's start, and SVG's white-space stays", async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Late',
      width: 200,
      height: 40,
      timeline: { duration: 1, loop: false, autoplay: true, muted: false }
    })
    graph.createNode('TEXT', frame.id, {
      name: 'Words',
      text: 'Hi',
      width: 200,
      height: 30,
      motionPresets: [
        {
          kind: 'text_stagger',
          offset: 2,
          settings: {
            textDelayGrouping: 'WORD',
            opacityEnabled: true,
            duration: 1,
            easing: easingPreset('LINEAR')
          }
        }
      ]
    })
    graph.createNode('VECTOR', frame.id, { name: 'Mark', width: 10, height: 10 })
    const drawn: DesignElement = {
      type: 'element',
      tagName: 'svg',
      attrs: {},
      children: [
        {
          type: 'element',
          tagName: 'text',
          attrs: {
            'white-space': 'pre',
            'stroke-dasharray': '4 2',
            'xml:space': 'preserve',
            'aria-hidden': 'true',
            'data-icon': 'note'
          },
          children: []
        }
      ]
    }
    const [react] = await layerComponents(graph, [frame.id], 'react', {
      vectorElement: () => structuredClone(drawn)
    })
    const code = fileText(react?.files ?? [], 'Late.tsx')
    // Hidden throughout, as the stagger has not begun.
    expect(code).toMatch(/opacity: \[0(, 0)+\]/)
    // React's names where it has them, as hast's JSX runtime gives them; the rest as written.
    expect(code).toContain('white-space="pre"')
    expect(code).toContain('strokeDasharray="4 2"')
    expect(code).toContain('xmlSpace="preserve"')
    expect(code).toContain('aria-hidden="true"')
    expect(code).toContain('data-icon="note"')
  })

  test('a held stagger jumps at its end rather than fading', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Held',
      width: 200,
      height: 40
    })
    graph.createNode('TEXT', frame.id, {
      name: 'Words',
      text: 'Hi',
      width: 200,
      height: 30,
      motionPresets: [
        {
          kind: 'text_stagger',
          offset: 0,
          settings: {
            textDelayGrouping: 'WORD',
            opacityEnabled: true,
            duration: 1,
            easing: easingPreset('HOLD')
          }
        }
      ]
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    const code = fileText(react?.files ?? [], 'Held.tsx')
    // At its start until just before its end, then at rest.
    expect(code).toContain('opacity: [0, 0, 0, 1, 1]')
    expect(code).toContain('times: [0, 0, 0.4995, 0.5, 1]')
  })

  test('a frame without motion imports no Motion', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Still',
      width: 10,
      height: 10
    })
    const [react] = await layerComponents(graph, [frame.id], 'react')
    expect(fileText(react?.files ?? [], 'Still.tsx')).not.toContain('motion')
  })
})
