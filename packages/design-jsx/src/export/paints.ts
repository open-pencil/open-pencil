import type { Effect, Fill, GradientTransform, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { UNSET_GLASS, UNSET_NOISE, UNSET_TEXTURE } from '@open-pencil/scene-graph/constants'
import {
  gradientTransformRows,
  isIdentityGradientTransform
} from '@open-pencil/scene-graph/gradient'
import {
  MESH_SIDES,
  meshOfPaint,
  uniformMesh,
  type MeshGradient
} from '@open-pencil/scene-graph/mesh'
import { isFigmaShaderPaint } from '@open-pencil/scene-graph/paints'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { shaderOfEffect, shaderOfPaint } from '@open-pencil/scene-graph/shaders'
import { appendAll } from '@open-pencil/std/arrays'

import { STROKE_ALIGN, STROKE_CAP, STROKE_JOIN } from '../enums'
import type { MeshInput, MeshVector } from '../helpers/paints'
import { formatColor, formatShadow } from './helpers'
import { helperCall, plainValue, type HelperCall, type JSXProp, type JSXValue } from './value'

const GRADIENT_HELPERS: Partial<Record<Fill['type'], string>> = {
  GRADIENT_LINEAR: 'linearGradient',
  GRADIENT_RADIAL: 'radialGradient',
  GRADIENT_ANGULAR: 'angularGradient',
  GRADIENT_DIAMOND: 'diamondGradient'
}

/** A mesh as {@link mesh} takes it: points as tuples, a uniform grid's left out. */
function meshInput(gradient: MeshGradient): MeshInput {
  const uniform = uniformMesh(gradient.columns, gradient.rows, () => gradient.colors[0])
  const tuple = (vector: Vector): MeshVector => [vector.x, vector.y]
  const isUniform = gradient.points.every(
    (point, index) =>
      MESH_SIDES.every((side) => point[side] === undefined) &&
      point.position.x === uniform.points[index].position.x &&
      point.position.y === uniform.points[index].position.y
  )
  return {
    columns: gradient.columns,
    rows: gradient.rows,
    colors: gradient.colors.map((color) => formatColor(color, color.a)),
    ...(isUniform
      ? {}
      : {
          points: gradient.points.map((point) => {
            const handles = MESH_SIDES.filter((side) => point[side] !== undefined)
            if (handles.length === 0) return tuple(point.position)
            return {
              position: tuple(point.position),
              ...Object.fromEntries(
                handles.map((side) => [side, tuple(point[side] ?? { x: 0, y: 0 })])
              )
            }
          })
        })
  }
}

function isIdentity(transform: GradientTransform | undefined): boolean {
  return !transform || isIdentityGradientTransform(transform)
}

/** A paint transform as authors write it, in Figma's rows. */
function rows(transform: GradientTransform | undefined) {
  return transform && gradientTransformRows(transform)
}

/** Paints and effects imported from Figma often spell out the default blend mode. */
function blendMode(mode: Fill['blendMode']): Fill['blendMode'] {
  return mode === 'NORMAL' || mode === 'PASS_THROUGH' ? undefined : mode
}

type Options = Record<string, JSXValue | undefined>

/** Helper options with defaults left out, or `undefined` when none differ. */
function options(entries: Options): Options | undefined {
  return Object.values(entries).some((value) => value !== undefined) ? entries : undefined
}

function fillValue(fill: Fill, node: SceneNode): JSXValue {
  const visible = fill.visible ? undefined : false
  const shader = shaderOfPaint(node, fill)
  if (shader) {
    // A preset with nothing but effects is written as just its effects.
    const { components, ...rest } = shader.preset
    return helperCall(
      'shader',
      plainValue(Object.keys(rest).length === 0 ? components : shader.preset),
      options({
        opacity: fill.opacity === 1 ? undefined : fill.opacity,
        visible,
        blendMode: blendMode(fill.blendMode)
      })
    )
  }
  const mesh = meshOfPaint(node, fill)
  if (mesh) {
    return helperCall(
      'mesh',
      plainValue(meshInput(mesh.mesh)),
      options({
        opacity: fill.opacity === 1 ? undefined : fill.opacity,
        visible,
        blendMode: blendMode(fill.blendMode)
      })
    )
  }
  // A colour with an alpha of its own, which text draws times the opacity, is written as fields.
  if (fill.type === 'SOLID' && fill.color.a === 1) {
    const whole = solidColorString(fill)
    return helperCall(
      'solid',
      whole ?? formatColor(fill.color),
      options({
        opacity: whole === null ? fill.opacity : undefined,
        visible,
        blendMode: blendMode(fill.blendMode)
      })
    )
  }
  const helper = GRADIENT_HELPERS[fill.type]
  if (helper && fill.gradientStops) {
    const stops = fill.gradientStops.map((stop) => [
      formatColor(stop.color, stop.color.a),
      stop.position
    ])
    return helperCall(
      helper,
      stops,
      options({
        opacity: fill.opacity === 1 ? undefined : fill.opacity,
        visible,
        blendMode: blendMode(fill.blendMode),
        transform: isIdentity(fill.gradientTransform)
          ? undefined
          : plainValue(rows(fill.gradientTransform))
      })
    )
  }
  // Other paints, such as images and patterns, have no helper; they render back from their fields.
  return plainValue({
    ...fill,
    gradientTransform: rows(fill.gradientTransform),
    imageTransform: rows(fill.imageTransform)
  })
}

/**
 * The colour string that reads back as a solid fill, its alpha the fill's opacity, or `null` when
 * the fill's colour has an alpha of its own or its opacity is not one a hex colour can hold.
 */
function solidColorString(fill: Fill): string | null {
  if (fill.color.a !== 1) return null
  const color = formatColor(fill.color, fill.opacity)
  return parseColor(color).a === fill.opacity ? color : null
}

/** A single visible solid paint fits the `bg` or text `color` shorthand. */
function solidShorthand(fills: Fill[]): string | null {
  if (fills.length !== 1) return null
  const [fill] = fills
  if (fill.type !== 'SOLID' || !fill.visible || blendMode(fill.blendMode)) return null
  return solidColorString(fill)
}

/** One paint as a colour prop takes it: a colour string when it is plain, its helper otherwise. */
export function paintPropValue(fill: Fill, node: SceneNode): JSXValue {
  return solidShorthand([fill]) ?? fillValue(fill, node)
}

export function collectFillProps(node: SceneNode, props: JSXProp[]): void {
  if (node.fills.length === 0) {
    // A text is painted black unless it says it is not painted.
    if (node.type === 'TEXT') props.push(['fills', []])
    return
  }
  const shorthand = solidShorthand(node.fills)
  if (shorthand) props.push([node.type === 'TEXT' ? 'color' : 'bg', shorthand])
  else props.push(['fills', node.fills.map((fill) => fillValue(fill, node))])
}

interface StrokeValue {
  [key: string]: JSXValue | undefined
  color: string
  /** Only when it differs from the colour's alpha, which the colour already carries. */
  opacity?: number
  weight?: number
  align?: string
  dash?: number[]
  cap?: string
  join?: string
  visible?: false
}

function strokeValue(stroke: Stroke): StrokeValue {
  return {
    color: formatColor(stroke.color, stroke.color.a),
    opacity: stroke.opacity === stroke.color.a ? undefined : stroke.opacity,
    weight: stroke.weight === 1 ? undefined : stroke.weight,
    align: stroke.align === 'INSIDE' ? undefined : STROKE_ALIGN.print(stroke.align),
    dash: stroke.dashPattern && stroke.dashPattern.length > 0 ? [...stroke.dashPattern] : undefined,
    cap: stroke.cap && STROKE_CAP.print(stroke.cap),
    join: stroke.join && STROKE_JOIN.print(stroke.join),
    visible: stroke.visible ? undefined : false
  }
}

const STROKE_SHORTHAND: Record<string, string> = {
  color: 'stroke',
  weight: 'strokeWidth',
  align: 'strokeAlign',
  dash: 'strokeDash'
}

/** Node-level cap and join apply to strokes that do not set their own. */
const DEFAULT_STROKE_CAP = 'NONE'
const DEFAULT_STROKE_JOIN = 'MITER'

/**
 * The shorthand props describe one stroke, and `strokeCap`/`strokeJoin` also set the node's
 * cap and join; they fit only when the stroke agrees with the node on both.
 */
function fitsStrokeShorthand(node: SceneNode, stroke: StrokeValue): boolean {
  if (stroke.visible !== undefined || stroke.opacity !== undefined) return false
  const nodeCap = STROKE_CAP.print(node.strokeCap)
  const nodeJoin = STROKE_JOIN.print(node.strokeJoin)
  return (stroke.cap ?? nodeCap) === nodeCap && (stroke.join ?? nodeJoin) === nodeJoin
}

function exportedStroke(stroke: Stroke): JSXValue {
  return isFigmaShaderPaint(stroke) ? plainValue({ ...stroke }) : strokeValue(stroke)
}

function shorthandStroke(node: SceneNode): StrokeValue | undefined {
  const [first] = node.strokes
  if (node.strokes.length !== 1 || isFigmaShaderPaint(first)) {
    return undefined
  }
  const only = strokeValue(first)
  return fitsStrokeShorthand(node, only) ? only : undefined
}

export function collectStrokeProps(node: SceneNode, props: JSXProp[]): void {
  const only = shorthandStroke(node)
  if (only) {
    for (const [key, value] of Object.entries(only)) {
      if (value !== undefined && key !== 'cap' && key !== 'join') {
        props.push([STROKE_SHORTHAND[key], value])
      }
    }
  } else if (node.strokes.length > 0) {
    props.push(['strokes', node.strokes.map(exportedStroke)])
  }
  if (node.strokeCap !== DEFAULT_STROKE_CAP)
    props.push(['strokeCap', STROKE_CAP.print(node.strokeCap)])
  if (node.strokeJoin !== DEFAULT_STROKE_JOIN) {
    props.push(['strokeJoin', STROKE_JOIN.print(node.strokeJoin)])
  }
  // With strokes, each stroke's own dash says it; the layer's follows the first.
  if (node.strokes.length === 0 && node.dashPattern.length > 0)
    props.push(['dashPattern', [...node.dashPattern]])
  if (node.independentStrokeWeights) {
    props.push([
      'strokeWeights',
      {
        top: node.borderTopWeight,
        right: node.borderRightWeight,
        bottom: node.borderBottomWeight,
        left: node.borderLeftWeight
      }
    ])
  }
}

const EFFECT_HELPERS: Record<Effect['type'], string> = {
  DROP_SHADOW: 'dropShadow',
  INNER_SHADOW: 'innerShadow',
  LAYER_BLUR: 'layerBlur',
  BACKGROUND_BLUR: 'backgroundBlur',
  FOREGROUND_BLUR: 'foregroundBlur',
  GLASS: 'glass',
  NOISE: 'noise',
  TEXTURE: 'texture',
  SHADER: 'shaderEffect'
}

/** A grain size as one number when both axes match, as Figma's plugin API writes it. */
function noiseSizeValue(size: Vector): JSXValue {
  return size.x === size.y ? size.x : { x: size.x, y: size.y }
}

function effectValue(effect: Effect, node: SceneNode): HelperCall {
  const visible = effect.visible ? undefined : false
  if (effect.type === 'SHADER') {
    const preset = shaderOfEffect(node, effect)?.preset
    const { components = [], ...rest } = preset ?? {}
    return helperCall(
      EFFECT_HELPERS.SHADER,
      plainValue(Object.keys(rest).length === 0 ? components : (preset ?? { components })),
      options({ visible })
    )
  }
  if (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW') {
    return helperCall(
      EFFECT_HELPERS[effect.type],
      options({
        x: effect.offset.x,
        y: effect.offset.y,
        radius: effect.radius,
        spread: effect.spread === 0 ? undefined : effect.spread,
        color: formatColor(effect.color, effect.color.a),
        visible,
        blendMode: blendMode(effect.blendMode),
        showShadowBehindNode: effect.showShadowBehindNode
      })
    )
  }
  if (effect.type === 'GLASS') {
    const lens = effect.glass ?? UNSET_GLASS
    return helperCall(
      EFFECT_HELPERS.GLASS,
      options({
        refraction: lens.refraction,
        depth: lens.depth,
        lightAngle: lens.lightAngle,
        lightIntensity: lens.lightIntensity,
        dispersion: lens.dispersion,
        radius: effect.radius,
        visible
      })
    )
  }
  if (effect.type === 'NOISE') {
    const grain = effect.noise ?? UNSET_NOISE
    return helperCall(
      EFFECT_HELPERS.NOISE,
      options({
        noiseType: grain.noiseType,
        noiseSize: noiseSizeValue(grain.noiseSize),
        density: grain.density,
        color: formatColor(effect.color, effect.color.a),
        secondaryColor: grain.secondaryColor
          ? formatColor(grain.secondaryColor, grain.secondaryColor.a)
          : undefined,
        opacity: grain.opacity,
        seed: grain.seed,
        visible
      })
    )
  }
  if (effect.type === 'TEXTURE') {
    const grain = effect.texture ?? UNSET_TEXTURE
    return helperCall(
      EFFECT_HELPERS.TEXTURE,
      options({
        noiseSize: noiseSizeValue(grain.noiseSize),
        radius: effect.radius,
        clipToShape: grain.clipToShape,
        seed: grain.seed,
        visible
      })
    )
  }
  if (effect.progressive) {
    const { startRadius, startOffset, endOffset } = effect.progressive
    return helperCall(
      EFFECT_HELPERS[effect.type],
      options({
        radius: effect.radius,
        startRadius,
        startOffset: { x: startOffset.x, y: startOffset.y },
        endOffset: { x: endOffset.x, y: endOffset.y },
        visible
      })
    )
  }
  return helperCall(
    EFFECT_HELPERS[effect.type],
    visible === undefined ? effect.radius : { radius: effect.radius, visible }
  )
}

function plainDropShadow(effect: Effect): string | null {
  const plain =
    effect.type === 'DROP_SHADOW' &&
    effect.spread === 0 &&
    !blendMode(effect.blendMode) &&
    effect.showShadowBehindNode === undefined
  return plain ? formatShadow(effect) : null
}

/**
 * `shadow` and `blur` describe a plain drop shadow followed by a layer blur, each optional,
 * in the order the renderer appends them; anything else needs `effects`.
 */
function effectShorthand(effects: Effect[]): JSXProp[] | null {
  if (effects.some((effect) => !effect.visible)) return null
  const shadow = effects.length > 0 ? plainDropShadow(effects[0]) : null
  const rest = shadow ? effects.slice(1) : effects
  if (rest.length > 1 || rest.some((effect) => effect.type !== 'LAYER_BLUR')) return null
  const props: JSXProp[] = []
  if (shadow) props.push(['shadow', shadow])
  for (const blur of rest) props.push(['blur', blur.radius])
  return props
}

/** Whether JSX writes `effect`: a Shader effect only with the preset that draws it. */
function hasJSXHelper(effect: Effect, node: SceneNode): boolean {
  if (effect.type === 'SHADER') return shaderOfEffect(node, effect) !== null
  return Object.hasOwn(EFFECT_HELPERS, effect.type)
}

/**
 * Each written effect's index in `node.effects` → its index among the effects JSX writes, which
 * leaves out those it has no helper for; a binding numbered by the layer's list follows it.
 */
export function writtenEffectIndices(node: SceneNode): Map<number, number> {
  const indices = new Map<number, number>()
  for (const [index, effect] of node.effects.entries()) {
    if (hasJSXHelper(effect, node)) indices.set(index, indices.size)
  }
  return indices
}

export function collectEffectProps(node: SceneNode, props: JSXProp[]): void {
  const effects = node.effects.filter((effect) => hasJSXHelper(effect, node))
  if (effects.length === 0) return
  appendAll(
    props,
    effectShorthand(effects) ?? [['effects', effects.map((effect) => effectValue(effect, node))]]
  )
}
