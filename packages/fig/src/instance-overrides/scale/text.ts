import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { scaledAtFloat32 } from '@open-pencil/scene-graph/scaling'

const scaledVector = (value: Vector, factor: number): Vector => ({
  x: value.x * factor,
  y: value.y * factor
})

/** Paragraph lengths in pixels. */
export const TEXT_NUMBER_LENGTHS = ['paragraphSpacing', 'paragraphIndent', 'listSpacing'] as const

/** Lengths that are pixels or a share of the font size; only pixels scale. */
const TEXT_SPACING_LENGTHS = ['lineHeight', 'letterSpacing'] as const

/** Decoration lengths, which are pixels, a share of the font size, or Figma's Auto. */
const DECORATION_LENGTHS = ['textDecorationThickness', 'textUnderlineOffset'] as const

export const TEXT_UNIT_LENGTHS = [...TEXT_SPACING_LENGTHS, ...DECORATION_LENGTHS] as const

function scaleTextLengths(props: NodeChange, factor: number): void {
  for (const field of TEXT_NUMBER_LENGTHS) {
    const value = props[field]
    if (value !== undefined) props[field] = value * factor
  }
  for (const field of TEXT_SPACING_LENGTHS) {
    const value = props[field]
    if (value?.units === 'PIXELS')
      props[field] = { ...value, value: scaledAtFloat32(value.value, factor) }
  }
  for (const field of DECORATION_LENGTHS) {
    const value = props[field]
    if (value?.units === 'PIXELS' && value.value !== undefined)
      props[field] = { ...value, value: value.value * factor }
  }
}

/**
 * Scale positional text data, not font identity or normalized glyph outlines. Sizes and spacing
 * take Figma's float32 product, one instance level at a time.
 */
export function scaleTextLayout(props: NodeChange, factor: number): void {
  if (props.fontSize !== undefined) props.fontSize = scaledAtFloat32(props.fontSize, factor)
  scaleTextLengths(props, factor)
  if (props.textData?.styleOverrideTable) {
    props.textData = structuredClone(props.textData)
    for (const style of props.textData.styleOverrideTable ?? []) scaleTextLayout(style, factor)
  }
  if (!props.derivedTextData) return
  const derived = structuredClone(props.derivedTextData)
  if (derived.layoutSize) derived.layoutSize = scaledVector(derived.layoutSize, factor)
  if (derived.truncatedHeight !== undefined) derived.truncatedHeight *= factor
  for (const glyph of derived.glyphs ?? []) {
    glyph.position = scaledVector(glyph.position, factor)
    glyph.fontSize = scaledAtFloat32(glyph.fontSize, factor)
  }
  for (const baseline of derived.baselines ?? []) {
    baseline.position = scaledVector(baseline.position, factor)
    baseline.width *= factor
    baseline.lineHeight *= factor
    baseline.lineAscent *= factor
    if (baseline.lineY !== undefined) baseline.lineY *= factor
  }
  props.derivedTextData = derived
}
