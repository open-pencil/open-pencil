import { expect, test } from 'bun:test'

import type { AppliedAnimationStyle } from '@figma/plugin-typings/plugin-api-standalone'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'

/** The Figma style a box applies first, as the API reads it back. */
function firstStyle(box: { animationStyles: AppliedAnimationStyle[] }) {
  const style = expectDefined(box.animationStyles[0], 'style')
  if (style.type !== 'FIGMA') throw new Error('Expected a Figma style')
  return style
}

function scene() {
  const api = new FigmaAPI(new SceneGraph())
  const frame = api.createFrame()
  frame.resize(600, 400)
  const box = api.createRectangle()
  box.resize(60, 60)
  frame.appendChild(box)
  return { api, frame, box }
}

const EASE_OUT = {
  type: 'EASE_OUT' as const,
  easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 }
}

// As live Figma's plugin API listed, applied and read back the same styles (2026-12-01).
test('figma.motion lists each preset with the settings it takes and their defaults', () => {
  const styles = scene().api.motion.figmaAnimationStyles()
  expect(styles.map((style) => style.styleId)).toEqual([
    'Position',
    'Scale',
    'Rotation',
    'Size',
    'Opacity',
    'Path',
    'TextStagger'
  ])
  const position = styles[0]
  expect(position.name).toBe('motion.preset_name.position')
  expect(position.props).toMatchObject({
    type: "'slide_in' | 'slide_out' | 'custom' // default: 'slide_in'",
    distance: 'number // default: 200',
    duration: 'number // default: 0.5 (s)',
    easing: 'easing // default: { type: "EASE_OUT" }'
  })
  expect(styles[6].props?.distance).toBe('number // default: 40 (px)')
})

test('an applied style reads back with every setting, its delay as its timeline offset', () => {
  const { box } = scene()
  const id = box.applyAnimationStyle('Position', { duration: 0.6, timelineOffset: 0.2 })
  const style = firstStyle(box)
  expect(style).toEqual({
    type: 'FIGMA',
    id,
    styleId: 'Position',
    name: 'motion.preset_name.position',
    duration: 0.6,
    timelineOffset: 0.2,
    props: {
      type: 'slide_in',
      direction: 'left',
      distance: 200,
      axis: 'xy',
      startX: 200,
      startY: 200,
      endX: 0,
      endY: 0,
      delay: 0.2,
      easing: EASE_OUT
    }
  })
})

test('an applied style keeps the settings it was given, and plays them', () => {
  const { api, box } = scene()
  box.applyAnimationStyle('Opacity', {
    props: { type: 'fadeOut', amount: 20, easing: { type: 'LINEAR' }, delay: 0.5 }
  })
  const style = firstStyle(box)
  expect(style.timelineOffset).toBe(0.5)
  expect(style.props).toMatchObject({ type: 'fadeOut', amount: 20, delay: 0.5 })
  const [preset] = expectDefined(graphOf(api).getNode(box.id), 'box').motionPresets
  expect(preset).toMatchObject({ kind: 'opacity', offset: 0.5, settings: { amount: 20 } })
  expect(preset.settings.delay).toBeUndefined()
})

test('a style is removed by the ID applying it returned', () => {
  const { box } = scene()
  const first = box.applyAnimationStyle('Opacity')
  const second = box.applyAnimationStyle('Scale', { duration: 0.3 })
  box.removeAnimationStyle(first)
  expect(box.animationStyles.map((style) => style.id)).toEqual([second])
})

test('applying rejects an unknown style, a setting it does not take, or a wrong value', () => {
  const { box } = scene()
  expect(() => box.applyAnimationStyle('Wobble')).toThrow('No animation style Wobble')
  expect(() => box.applyAnimationStyle('Position', { props: { amount: 2 } })).toThrow(
    'Position has no property amount'
  )
  expect(() => box.applyAnimationStyle('Position', { props: { type: 'zoom' } })).toThrow(
    'Unexpected value for type'
  )
  expect(() => box.applyAnimationStyle('Position', { type: 'CUSTOM' })).toThrow(
    'Custom animation styles are not supported'
  )
  expect(box.animationStyles).toEqual([])
})

test('physicalSpringToNormalized gives the bounce of a physical spring', () => {
  const { api } = scene()
  // Critically damped, a spring does not bounce.
  expect(
    api.motion.physicalSpringToNormalized({ mass: 1, stiffness: 100, damping: 20 })
  ).toBeCloseTo(0, 5)
  expect(() =>
    api.motion.physicalSpringToNormalized({ mass: 0, stiffness: 1, damping: 1 })
  ).toThrow()
})

test('the document and its pages have no Motion members, as in Figma', () => {
  const { api, box } = scene()
  for (const member of [
    'animationStyles',
    'applyAnimationStyle',
    'manualKeyframeTracks',
    'timelines'
  ]) {
    expect(member in api.root).toBe(false)
    expect(member in api.currentPage).toBe(false)
    expect(member in box).toBe(true)
  }
})
