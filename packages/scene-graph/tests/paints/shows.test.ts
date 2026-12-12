import { expect, test } from 'bun:test'

import type { Fill } from '@open-pencil/scene-graph'
import {
  isDrawnPaint,
  isFigmaShaderPaint,
  isVisibleNonZeroPaint,
  isVisibleNonZeroStroke,
  paintShows
} from '@open-pencil/scene-graph/paints'
import { asDouble } from '@open-pencil/test-support/doubles'

const red = { r: 1, g: 0, b: 0, a: 1 }
const solid = (patch: Partial<Fill> = {}): Fill => ({
  type: 'SOLID',
  color: red,
  opacity: 1,
  visible: true,
  ...patch
})

// Figma desktop (2026-11-14): a fill at 0% opacity or hidden casts no shadow and has no render
// bounds; a clickable paint is one that shows something, so the two are one rule.
test('a paint shows when it is visible and not wholly transparent', () => {
  expect(paintShows(solid())).toBe(true)
  expect(paintShows(solid({ opacity: 0.01 }))).toBe(true)
  expect(paintShows(solid({ opacity: 0 }))).toBe(false)
  expect(paintShows(solid({ visible: false }))).toBe(false)
  expect(paintShows(solid({ color: { ...red, a: 0 } }))).toBe(false)
  expect(paintShows(solid({ opacity: Number.NaN }))).toBe(false)
  const stops = (a: number) => [
    { position: 0, color: { ...red, a } },
    { position: 1, color: { ...red, a: 0 } }
  ]
  expect(paintShows(solid({ type: 'GRADIENT_LINEAR', gradientStops: stops(0) }))).toBe(false)
  expect(paintShows(solid({ type: 'GRADIENT_LINEAR', gradientStops: stops(0.5) }))).toBe(true)
})

test('OpenPencil draws a visible paint unless it is a Figma shader', () => {
  const shader = solid({ type: 'CUSTOM', customEffectAssetRef: { key: 'abc', version: 'v1' } })
  expect(isFigmaShaderPaint(shader)).toBe(true)
  expect(isFigmaShaderPaint(solid())).toBe(false)
  expect(isDrawnPaint(solid())).toBe(true)
  expect(isDrawnPaint(solid({ visible: false }))).toBe(false)
  expect(isDrawnPaint(shader)).toBe(false)
})

test('a paint is visible and nonzero only when shown at an opacity above 0%', () => {
  expect(isVisibleNonZeroPaint(solid())).toBe(true)
  expect(isVisibleNonZeroPaint(solid({ opacity: 0.01 }))).toBe(true)
  expect(isVisibleNonZeroPaint(solid({ color: { ...red, a: 0 } }))).toBe(true)
  expect(isVisibleNonZeroPaint(solid({ type: 'CUSTOM' }))).toBe(true)
  expect(isVisibleNonZeroPaint(solid({ visible: false }))).toBe(false)
  expect(isVisibleNonZeroPaint(asDouble<Fill>({ ...solid(), visible: undefined }))).toBeFalsy()
  expect(isVisibleNonZeroPaint(solid({ opacity: 0 }))).toBe(false)
  expect(isVisibleNonZeroPaint(solid({ opacity: -1 }))).toBe(false)
  expect(isVisibleNonZeroPaint(solid({ opacity: Number.NaN }))).toBe(false)
  expect(isVisibleNonZeroPaint(asDouble<Fill>({ ...solid(), opacity: undefined }))).toBe(false)
})

test('a stroke is visible and nonzero only with a weight above 0 too', () => {
  const stroke = (weight: number, patch: Partial<Fill> = {}) => ({ ...solid(patch), weight })
  expect(isVisibleNonZeroStroke(stroke(1))).toBe(true)
  expect(isVisibleNonZeroStroke(stroke(0))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(-1))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(Number.NaN))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(1, { opacity: 0 }))).toBe(false)
  expect(isVisibleNonZeroStroke(stroke(1, { visible: false }))).toBe(false)
})
