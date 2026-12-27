import type { ColorProfile, SceneNode } from '@open-pencil/scene-graph'
import { formatTextLength } from '@open-pencil/scene-graph/text'

import type { DesignStyleDeclaration } from '../types'
import { fillToCSS } from './css'

/** A text's or a range's decoration, with the details that style it. */
type DecorationStyle = Pick<
  SceneNode,
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationFills'
  | 'textDecorationThickness'
  | 'textUnderlineOffset'
  | 'textDecorationSkipInk'
>

/** Underline or strikethrough as CSS writes it: Figma's offset is CSS's, from the baseline. */
export function decorationCSS(
  style: DecorationStyle,
  profile: ColorProfile
): DesignStyleDeclaration {
  if (style.textDecoration === 'NONE') return {}
  const underline = style.textDecoration === 'UNDERLINE'
  const css: DesignStyleDeclaration = {
    'text-decoration-line': underline ? 'underline' : 'line-through'
  }
  if (style.textDecorationStyle !== 'SOLID') {
    css['text-decoration-style'] = style.textDecorationStyle.toLowerCase()
  }
  const color = fillToCSS(
    style.textDecorationFills.find((fill) => fill.visible),
    profile
  )
  if (color) css['text-decoration-color'] = color
  if (style.textDecorationThickness !== null) {
    css['text-decoration-thickness'] = formatTextLength(style.textDecorationThickness)
  }
  if (underline && style.textUnderlineOffset !== null) {
    css['text-underline-offset'] = formatTextLength(style.textUnderlineOffset)
  }
  if (underline && !style.textDecorationSkipInk) css['text-decoration-skip-ink'] = 'none'
  return css
}

/** Whether a decoration sets a length in percent, which CSS takes of the size it is set at. */
export function followsFontSize(style: DecorationStyle): boolean {
  if (style.textDecoration === 'NONE') return false
  const offset = style.textDecoration === 'UNDERLINE' ? style.textUnderlineOffset : null
  return style.textDecorationThickness?.unit === 'PERCENT' || offset?.unit === 'PERCENT'
}
