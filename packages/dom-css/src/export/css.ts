import cssesc from 'cssesc'

import type {
  ColorProfile,
  Effect,
  Fill,
  SceneNode,
  Stroke,
  TextLength
} from '@open-pencil/scene-graph'
import { blurSigma } from '@open-pencil/scene-graph/blur'
import { colorToCSS, colorToHex, colorToProfileCSS } from '@open-pencil/scene-graph/color'
import { CSS_BLEND_MODE } from '@open-pencil/scene-graph/css'
import { gradientPoint } from '@open-pencil/scene-graph/gradient'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import type { Color } from '@open-pencil/scene-graph/primitives'

import type { DesignStyleDeclaration } from '../types'

/**
 * A document color in CSS, its components being in `profile`. An sRGB document's opaque colors
 * are hex, which Tailwind matches to its palette, and translucent ones `rgba()`; a Display P3
 * document's are `color(display-p3 …)`, so a browser shows them as the canvas does.
 */
export function cssColor(color: Color, profile: ColorProfile): string {
  if (profile === 'display-p3') return colorToProfileCSS(color, profile, profile)
  return color.a >= 1 ? colorToHex(color) : colorToCSS(color)
}

export function fillToCSS(fill: Fill | undefined, profile: ColorProfile): string | undefined {
  if (fill?.type !== 'SOLID' || !fill.visible) return undefined
  return cssColor({ ...fill.color, a: fill.opacity }, profile)
}

export function showsOnlyShaders(fills: readonly Fill[]): boolean {
  return !fills.some(isDrawnPaint) && fills.some((fill) => fill.visible)
}

export type BorderSide = 'top' | 'right' | 'bottom' | 'left'

/**
 * The stroke a layer projects as its border, with its index for the bindings that name it: the
 * first one drawn, since a hidden or shader stroke draws nothing in CSS.
 */
export function projectedStroke(node: SceneNode): { stroke: Stroke; index: number } | undefined {
  const index = node.strokes.findIndex(isDrawnPaint)
  return index === -1 ? undefined : { stroke: node.strokes[index], index }
}

/**
 * The width of each side of the border a layer's projected stroke draws, zero without one. A
 * border insets the box its absolutely positioned children are placed in, where a stroke does not.
 */
export function borderWidths(node: SceneNode): Record<BorderSide, number> {
  const projected = projectedStroke(node)
  if (!projected) return { top: 0, right: 0, bottom: 0, left: 0 }
  if (!node.independentStrokeWeights) {
    const weight = projected.stroke.weight
    return { top: weight, right: weight, bottom: weight, left: weight }
  }
  return {
    top: node.borderTopWeight,
    right: node.borderRightWeight,
    bottom: node.borderBottomWeight,
    left: node.borderLeftWeight
  }
}

export const SIDE_WEIGHT_FIELDS: Record<BorderSide, string> = {
  top: 'borderTopWeight',
  right: 'borderRightWeight',
  bottom: 'borderBottomWeight',
  left: 'borderLeftWeight'
}

export function borderWidthField(node: SceneNode, side: BorderSide): string {
  return node.independentStrokeWeights ? SIDE_WEIGHT_FIELDS[side] : 'strokeWeight'
}

/**
 * Whether a layer's stroke can be drawn as box shadows, which take no room, rather than as a
 * border: a solid stroke can be, a dashed one cannot. An image keeps a border, since it would
 * cover an inset shadow; an image has no children, so this alone answers for a parent.
 */
export function strokeDrawsAsShadows(node: SceneNode): boolean {
  const projected = projectedStroke(node)
  return projected !== undefined && !strokeIsDashed(projected.stroke)
}

/**
 * Whether a layer's stroke is drawn as box shadows: in preview every one that can be, as the
 * canvas draws strokes; in exported code one outside the edge or centred on it, which a border,
 * drawn inside the edge and taking room, cannot draw.
 */
export function strokeIsShadows(node: SceneNode, preview: boolean): boolean {
  if (!strokeDrawsAsShadows(node)) return false
  return preview || projectedStroke(node)?.stroke.align !== 'INSIDE'
}

export function strokeDrawsOutsideAsShadows(node: SceneNode): boolean {
  return strokeDrawsAsShadows(node) && projectedStroke(node)?.stroke.align !== 'INSIDE'
}

/** Whether a stroke draws dashed; one without its own dash draws solid. */
export function strokeIsDashed(stroke: Stroke): boolean {
  return (stroke.dashPattern ?? []).length > 0
}

export function strokeColorToCSS(
  stroke: Stroke | undefined,
  profile: ColorProfile
): string | undefined {
  if (!stroke || !isDrawnPaint(stroke)) {
    return undefined
  }
  return cssColor({ ...stroke.color, a: stroke.opacity }, profile)
}

/** A bound field's CSS: `var()` where its variable draws the value, else the literal. */
export type EffectFieldCSS = (field: string, literal: string) => string

export const literalFieldCSS: EffectFieldCSS = (_field, literal) => literal

export function px(value: number): string {
  return `${Number(value.toFixed(3))}px`
}

/**
 * An effect's blur as a CSS length of `sigmas` times the Gaussian the canvas blurs it by: a
 * literal length, or the bound variable, whose value is a Figma radius, scaled in `calc()`.
 */
function blurLength(effect: Effect, index: number, css: EffectFieldCSS, sigmas: number): string {
  const literal = `${effect.radius}px`
  const bound = css(`effects/${index}/radius`, literal)
  if (bound !== literal) return `calc(${bound} * ${Number((sigmas * blurSigma(1)).toFixed(6))})`
  return px(sigmas * blurSigma(effect.radius))
}

/**
 * A shadow as `box-shadow` writes it, or as `text-shadow` does without its spread. CSS blurs a
 * shadow by half its blur length, so the length is twice the sigma the canvas blurs it by.
 */
function shadowToCSS(
  effect: Effect,
  index: number,
  css: EffectFieldCSS,
  profile: ColorProfile,
  spread = true
): string {
  const inset = effect.type === 'INNER_SHADOW' ? 'inset ' : ''
  const length = (property: string, value: number) =>
    css(`effects/${index}/${property}`, `${value}px`)
  const parts = [
    `${inset}${length('offsetX', effect.offset.x)}`,
    length('offsetY', effect.offset.y),
    blurLength(effect, index, css, 2)
  ]
  if (spread) parts.push(length('spread', effect.spread))
  parts.push(css(`effects/${index}/color`, cssColor(effect.color, profile)))
  return parts.join(' ')
}

/** A blur as CSS's `blur()` takes it: the sigma itself, as the canvas blurs by. */
function blurToCSS(effect: Effect, index: number, css: EffectFieldCSS): string {
  return `blur(${blurLength(effect, index, css, 1)})`
}

const isShadow = (effect: Effect) => effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW'

/** The visible effects with the index a bound field names them by. */
function visibleEffects(effects: Effect[]): [number, Effect][] {
  return [...effects.entries()].filter(([, effect]) => effect.visible)
}

const isLayerBlur = (effect: Effect) =>
  effect.type === 'LAYER_BLUR' || effect.type === 'FOREGROUND_BLUR'

export function blursInCSS(effects: readonly Effect[]): boolean {
  return effects.some(
    (effect) => effect.visible && (isLayerBlur(effect) || effect.type === 'BACKGROUND_BLUR')
  )
}

/**
 * The blurs as the canvas draws them: the first visible layer blur as `filter`, and every
 * background blur in turn as `backdrop-filter`.
 */
function addBlurs(
  style: DesignStyleDeclaration,
  visible: [number, Effect][],
  css: EffectFieldCSS
): void {
  const layer = visible.find(([, effect]) => isLayerBlur(effect))
  if (layer) style.filter = blurToCSS(layer[1], layer[0], css)
  const backdrop = visible.filter(([, effect]) => effect.type === 'BACKGROUND_BLUR')
  if (backdrop.length > 0) {
    style['backdrop-filter'] = backdrop
      .map(([index, effect]) => blurToCSS(effect, index, css))
      .join(' ')
  }
}

// Chromium and Firefox have no `plus-darker`, so a linear burn shadow stays a plain one.
const BROWSER_BLEND_MODES = new Set(
  Object.values(CSS_BLEND_MODE).filter((blend) => blend !== 'normal' && blend !== 'plus-darker')
)

function dropShadowBlendMode(effect: Effect): string | null {
  if (effect.type !== 'DROP_SHADOW' || !effect.blendMode) {
    return null
  }
  const blend = CSS_BLEND_MODE[effect.blendMode]
  return blend && BROWSER_BLEND_MODES.has(blend) ? blend : null
}

export function hasBlendedDropShadow(effects: readonly Effect[]): boolean {
  return effects.some((effect) => effect.visible && dropShadowBlendMode(effect) !== null)
}

function dropShadowsFromFirstBlended(visible: [number, Effect][]): [number, Effect][] {
  const firstBlended = visible.findIndex(([, effect]) => dropShadowBlendMode(effect) !== null)
  if (firstBlended === -1) {
    return []
  }
  return visible.slice(firstBlended).filter(([, effect]) => effect.type === 'DROP_SHADOW')
}

export interface CarriedShadowCSS {
  boxShadow: string
  blend: string | null
}

export function carriedShadowsToCSS(
  effects: Effect[],
  css: EffectFieldCSS,
  profile: ColorProfile
): CarriedShadowCSS[] {
  return dropShadowsFromFirstBlended(visibleEffects(effects)).map(([index, effect]) => ({
    boxShadow: shadowToCSS(effect, index, css, profile),
    blend: dropShadowBlendMode(effect)
  }))
}

/**
 * Every visible shadow, in order, plus layer and background blur. `css` names the variable a
 * bound field, such as `effects/0/radius`, draws from.
 */
export function effectsToCSS(
  effects: Effect[],
  css: EffectFieldCSS,
  profile: ColorProfile,
  withoutCarriedShadows = false
): DesignStyleDeclaration {
  const style: DesignStyleDeclaration = {}
  const visible = visibleEffects(effects)
  const carried = new Set(withoutCarriedShadows ? dropShadowsFromFirstBlended(visible) : [])
  const shadows = visible.filter((entry) => isShadow(entry[1]) && !carried.has(entry))
  if (shadows.length > 0) {
    style['box-shadow'] = shadows
      .map(([index, effect]) => shadowToCSS(effect, index, css, profile))
      .join(', ')
  }
  addBlurs(style, visible, css)
  return style
}

/**
 * Text's effects: each visible drop shadow as `text-shadow`, which has no spread and shadows the
 * glyphs, and its layer and background blurs. An inner shadow has no form CSS gives text.
 */
export function textEffectsToCSS(
  effects: Effect[],
  css: EffectFieldCSS,
  profile: ColorProfile
): DesignStyleDeclaration {
  const style: DesignStyleDeclaration = {}
  const visible = visibleEffects(effects)
  const shadows = visible.filter(([, effect]) => effect.type === 'DROP_SHADOW')
  if (shadows.length > 0) {
    style['text-shadow'] = shadows
      .map(([index, effect]) => shadowToCSS(effect, index, css, profile, false))
      .join(', ')
  }
  addBlurs(style, visible, css)
  return style
}

/** A line height as CSS writes it: a percent as the unitless multiple that follows the font size. */
export function lineHeightToCSS(length: TextLength): string {
  return length.unit === 'PIXELS' ? `${length.value}px` : String(length.value / 100)
}

/** A letter spacing as CSS writes it: a percent of the font size in `em`. */
export function letterSpacingToCSS(length: TextLength): string {
  return length.unit === 'PIXELS' ? `${length.value}px` : `${length.value / 100}em`
}

/**
 * Room for the spacing CSS puts after a line's last letter. A layer fits and aligns its lines by
 * their glyphs, without that spacing, so a spaced text's box is one spacing wider than its own
 * width and a negative margin takes the spacing back: lines break and align as on the canvas, and
 * the text takes the room it does there. Browsers put the spacing on a glyph's right in either
 * direction, so the margin is on the right. `spacing` is the CSS the text's letter spacing is
 * written as, which may refer to a token.
 */
export function letterSpacingRoomCSS(
  length: TextLength,
  spacing: string,
  widths: Partial<Pick<DesignStyleDeclaration, 'width' | 'min-width' | 'max-width'>>
): DesignStyleDeclaration {
  const literal = spacing === letterSpacingToCSS(length)
  // Its width and the limits on it each grow by the spacing, so none cuts into the room.
  const grown = Object.fromEntries(
    (['width', 'min-width', 'max-width'] as const).flatMap((property) => {
      const value = widths[property]
      return value === undefined ? [] : [[property, `calc(${value} + ${spacing})`]]
    })
  )
  return {
    ...grown,
    'margin-right': literal
      ? letterSpacingToCSS({ ...length, value: -length.value })
      : `calc(-1 * ${spacing})`
  }
}

/** A share of the layer's box as a CSS percentage. */
function percent(value: number): string {
  return `${Number((value * 100).toFixed(3))}%`
}

/** The stops, each at `place(position)`, its own position unless the gradient line differs. */
function gradientStopsCSS(
  fill: Fill,
  profile: ColorProfile,
  place: (position: number) => number = (p) => p
): string {
  return (fill.gradientStops ?? [])
    .map((stop) => {
      const color = cssColor({ ...stop.color, a: stop.color.a * fill.opacity }, profile)
      return `${color} ${percent(place(stop.position))}`
    })
    .join(', ')
}

/** A P3 gradient blends in its own components, as the canvas does; CSS would blend in Oklab. */
function interpolation(profile: ColorProfile): string {
  return profile === 'display-p3' ? ' in display-p3' : ''
}

/**
 * Where a linear gradient's stops fall on CSS's gradient line, which runs through the box's
 * centre at the gradient's angle and ends where the corners meet it: a stop at `position` along
 * the paint's own handles lands at the share of that line its point lies at, so the colours sit
 * where the canvas draws them whatever the angle and the box.
 */
function cssLinePosition(
  fill: Fill,
  width: number,
  height: number,
  angle: number
): (position: number) => number {
  const t = fill.gradientTransform
  if (!t || width <= 0 || height <= 0) return (position) => position
  const start = gradientPoint(t, { x: 0, y: 0.5 })
  const end = gradientPoint(t, { x: 1, y: 0.5 })
  const radians = (angle * Math.PI) / 180
  const direction = { x: Math.sin(radians), y: -Math.cos(radians) }
  const length = Math.abs(width * direction.x) + Math.abs(height * direction.y)
  return (position) => {
    const x = (start.x + (end.x - start.x) * position) * width - width / 2
    const y = (start.y + (end.y - start.y) * position) * height - height / 2
    return (x * direction.x + y * direction.y) / length + 0.5
  }
}

/**
 * The CSS angle of a linear or angular gradient across a `width` by `height` box: 0deg points
 * up and 90deg right, measured from where the gradient starts to where it ends.
 */
function gradientAngle(fill: Fill, width: number, height: number): number {
  const t = fill.gradientTransform
  if (!t) return 90
  const start = gradientPoint(t, { x: 0, y: 0.5 })
  const end = gradientPoint(t, { x: 1, y: 0.5 })
  const degrees =
    (Math.atan2((end.x - start.x) * width, -(end.y - start.y) * height) * 180) / Math.PI
  return Number((((degrees % 360) + 360) % 360).toFixed(3))
}

/** A gradient fill as a CSS image over a `width` by `height` box, or undefined for a diamond. */
export function gradientToCSS(
  fill: Fill,
  width: number,
  height: number,
  profile: ColorProfile
): string | undefined {
  const t = fill.gradientTransform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  const center = gradientPoint(t, { x: 0.5, y: 0.5 })
  if (fill.type === 'GRADIENT_LINEAR') {
    const angle = gradientAngle(fill, width, height)
    const stops = gradientStopsCSS(fill, profile, cssLinePosition(fill, width, height, angle))
    return `linear-gradient(${angle}deg${interpolation(profile)}, ${stops})`
  }
  if (fill.type === 'GRADIENT_RADIAL') {
    const right = gradientPoint(t, { x: 1, y: 0.5 })
    const bottom = gradientPoint(t, { x: 0.5, y: 1 })
    const rx = Math.hypot(right.x - center.x, right.y - center.y)
    const ry = Math.hypot(bottom.x - center.x, bottom.y - center.y)
    const shape = `${percent(rx)} ${percent(ry)} at ${percent(center.x)} ${percent(center.y)}`
    return `radial-gradient(${shape}${interpolation(profile)}, ${gradientStopsCSS(fill, profile)})`
  }
  if (fill.type === 'GRADIENT_ANGULAR') {
    const from = gradientAngle(fill, width, height)
    const at = `${percent(center.x)} ${percent(center.y)}`
    return `conic-gradient(from ${from}deg at ${at}${interpolation(profile)}, ${gradientStopsCSS(fill, profile)})`
  }
  return undefined
}

/** Two CSS lengths added: in pixels where both are, else in `calc()`. */
export function sumLengths(a: string, b: string): string {
  const pixels = /^-?[\d.]+px$/
  return pixels.test(a) && pixels.test(b)
    ? `${Number.parseFloat(a) + Number.parseFloat(b)}px`
    : `calc(${a} + ${b})`
}

/**
 * Words CSS reads as keywords where a family name goes: the generic families, which a name
 * written without quotes would select, and the keywords every property takes.
 */
const FONT_FAMILY_KEYWORDS = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'default'
])

/** A word CSS reads as an identifier: a letter, `_`, or any non-ASCII first, `-` allowed before it. */
const IDENTIFIER = /^-?[_a-zA-Z\u0080-\u{10FFFF}][-\w\u0080-\u{10FFFF}]*$/u

/**
 * A family name as CSS writes it in `font-family`: as it is when its words are identifiers CSS
 * reads back as the name, such as `Open Sans`, and otherwise a quoted string, such as for a name
 * that starts with a digit or holds a semicolon, which would end the declaration.
 */
export function cssFontFamily(name: string): string {
  const words = name.split(' ')
  const plain = words.every(
    (word) => IDENTIFIER.test(word) && !FONT_FAMILY_KEYWORDS.has(word.toLowerCase())
  )
  return plain ? name : cssesc(name, { quotes: 'double', wrap: true })
}
