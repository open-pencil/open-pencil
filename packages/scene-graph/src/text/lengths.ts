import { scaledAtFloat32 } from '../scaling/precision'
import type { TextLength } from '../types'

/** No letter spacing, as a new text has it and as Figma writes it. */
export const NO_LETTER_SPACING: TextLength = { value: 0, unit: 'PERCENT' }

/** `length` in pixels at `fontSize`. */
export function textLengthPixels(length: TextLength, fontSize: number): number {
  return length.unit === 'PIXELS' ? length.value : (length.value / 100) * fontSize
}

/** A line height in pixels at `fontSize`, or null when it is automatic. */
export function lineHeightPixels(lineHeight: TextLength | null, fontSize: number): number | null {
  return lineHeight ? textLengthPixels(lineHeight, fontSize) : null
}

/**
 * How far apart a line height sets lines at `fontSize`, as Figma steps them: a height in pixels
 * as it is, a percent one to whole pixels (Figma desktop 126); null when it is automatic.
 */
export function lineStepPixels(lineHeight: TextLength | null, fontSize: number): number | null {
  if (!lineHeight) return null
  const pixels = textLengthPixels(lineHeight, fontSize)
  return lineHeight.unit === 'PIXELS' ? pixels : Math.round(pixels)
}

/** How far an automatic line height steps lines when no font metrics measure them. */
const ESTIMATED_LINE_STEP = 1.2

/**
 * How far apart lines step where no font metrics measure them: as `lineStepPixels` steps them,
 * and 1.2 times the font size when automatic.
 */
export function estimatedLineStep(lineHeight: TextLength | null, fontSize: number): number {
  return lineStepPixels(lineHeight, fontSize) ?? fontSize * ESTIMATED_LINE_STEP
}

/** A length in pixels, as a bound number variable and most authored formats give one. */
export function pixelLength(value: number): TextLength {
  return { value, unit: 'PIXELS' }
}

/** A length as a percent of the font size. */
export function percentLength(value: number): TextLength {
  return { value, unit: 'PERCENT' }
}

/**
 * `length` scaled by `factor`: pixels scale at Figma's float32 (`scaledAtFloat32`), a percent
 * already follows the font size.
 */
export function scaledTextLength(length: TextLength, factor: number): TextLength {
  return length.unit === 'PIXELS' ? pixelLength(scaledAtFloat32(length.value, factor)) : length
}

/** `length` as people read it: `24px` or `150%`. */
export function formatTextLength(length: TextLength): string {
  return length.unit === 'PIXELS' ? `${length.value}px` : `${length.value}%`
}
