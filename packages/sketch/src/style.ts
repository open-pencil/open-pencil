import type {
  BlendMode,
  Effect,
  Fill,
  ImageScaleMode,
  Stroke,
  StrokeCap,
  StrokeJoin
} from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'
import {
  ellipticalGradientTransform,
  linearGradientTransform
} from '@open-pencil/scene-graph/gradient'
import type { Color, Size, Vector } from '@open-pencil/scene-graph/primitives'

import { lookup } from './enums'
import { parsePoint } from './geometry'
import type { SketchImages } from './images'
import type { FileFormat, SketchStyle } from './model'

/** Sketch's blend modes; plus darker and plus lighter are linear burn and linear dodge. */
const BLEND_MODES = {
  0: 'NORMAL',
  1: 'DARKEN',
  2: 'MULTIPLY',
  3: 'COLOR_BURN',
  4: 'LIGHTEN',
  5: 'SCREEN',
  6: 'COLOR_DODGE',
  7: 'OVERLAY',
  8: 'SOFT_LIGHT',
  9: 'HARD_LIGHT',
  10: 'DIFFERENCE',
  11: 'EXCLUSION',
  12: 'HUE',
  13: 'SATURATION',
  14: 'COLOR',
  15: 'LUMINOSITY',
  16: 'LINEAR_BURN',
  17: 'LINEAR_DODGE'
} as const satisfies Record<FileFormat.BlendMode, BlendMode>

export function blendMode(mode: FileFormat.BlendMode | undefined): BlendMode {
  return lookup<FileFormat.BlendMode, BlendMode>(BLEND_MODES, mode, 'NORMAL')
}

export function color(value: FileFormat.Color | undefined): Color {
  if (!value) return { ...BLACK }
  return { r: value.red, g: value.green, b: value.blue, a: value.alpha }
}

/**
 * A solid paint of a Sketch colour. Its alpha becomes the paint's opacity over an opaque colour, as
 * Figma keeps a solid paint, which is how the renderer and exporters read one.
 */
export function solidPaint(value: FileFormat.Color | undefined): Fill {
  const { a, ...rgb } = color(value)
  return { type: 'SOLID', color: { ...rgb, a: 1 }, opacity: a, visible: true }
}

const SCALE_MODES = {
  0: 'TILE',
  1: 'FILL',
  2: 'CROP',
  3: 'FIT'
} as const satisfies Record<FileFormat.PatternFillType, ImageScaleMode>

const IDENTITY = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

type GradientFillType = 'GRADIENT_LINEAR' | 'GRADIENT_RADIAL' | 'GRADIENT_ANGULAR'

const GRADIENT_TYPES = {
  0: 'GRADIENT_LINEAR',
  1: 'GRADIENT_RADIAL',
  2: 'GRADIENT_ANGULAR'
} as const satisfies Record<FileFormat.GradientType, GradientFillType>

/**
 * A gradient in the layer's unit square. A linear one runs from `from` to `to`. A radial one is
 * centred on `from` and reaches `to`; its other radius is `elipseLength` times as long on screen,
 * square to the first. An angular one ignores its ends and turns clockwise from three o'clock about
 * the layer's centre, its angles even on screen. Measured against sketchtool 2025.3 renders. A
 * side of length 0 counts as 1, as the renderer scales the unit square (`canvas/fills/paint.ts`).
 */
function gradientTransform(type: GradientFillType, gradient: FileFormat.Gradient, box: Size) {
  const from = parsePoint(gradient.from)
  const to = parsePoint(gradient.to)
  const width = box.width || 1
  const height = box.height || 1
  if (type === 'GRADIENT_LINEAR') return linearGradientTransform(from, to, width, height)
  if (type === 'GRADIENT_ANGULAR') {
    return ellipticalGradientTransform(
      { x: 0.5, y: 0.5 },
      { x: 1, y: 0.5 },
      { x: 0.5, y: 0.5 + (0.5 * width) / height }
    )
  }
  // The first radius on screen, turned a quarter and scaled, back in the unit square.
  const screen: Vector = { x: (to.x - from.x) * width, y: (to.y - from.y) * height }
  const ratio = gradient.elipseLength || 1
  const other: Vector = {
    x: from.x + (-screen.y * ratio) / width,
    y: from.y + (screen.x * ratio) / height
  }
  return ellipticalGradientTransform(from, to, other)
}

/** What a fill paints with; noise, which older files hold, is not drawn. */
const FILL_KINDS = {
  0: 'color',
  1: 'gradient',
  4: 'pattern'
} as const satisfies Record<FileFormat.FillType, string>

type PaintSource = Pick<
  FileFormat.Fill,
  'isEnabled' | 'color' | 'fillType' | 'gradient' | 'contextSettings'
> &
  Partial<Pick<FileFormat.Fill, 'image' | 'patternFillType' | 'patternTileScale'>>

/** A fill or border's paint; null for one this reader does not draw. */
function paint(source: PaintSource, box: Size, images: SketchImages): Fill | null {
  const visible = source.isEnabled
  const blend = blendMode(source.contextSettings.blendMode)
  const opacity = source.contextSettings.opacity
  switch (lookup<FileFormat.FillType, string>(FILL_KINDS, source.fillType, 'none')) {
    case 'color':
      // A colour fill is as opaque as its colour: Sketch draws it without its context's opacity,
      // which only gradients and images take (sketchtool 2025.3).
      return { ...solidPaint(source.color), visible, blendMode: blend }
    case 'gradient': {
      const type = lookup<FileFormat.GradientType, GradientFillType>(
        GRADIENT_TYPES,
        source.gradient.gradientType,
        'GRADIENT_LINEAR'
      )
      return {
        type,
        visible,
        opacity,
        blendMode: blend,
        color: { ...BLACK },
        gradientStops: source.gradient.stops.map((stop) => ({
          position: stop.position,
          color: color(stop.color)
        })),
        gradientTransform: gradientTransform(type, source.gradient, box)
      }
    }
    case 'pattern': {
      const hash = images.hash(source.image)
      if (!hash) return null
      const mode = lookup<FileFormat.PatternFillType, ImageScaleMode>(
        SCALE_MODES,
        source.patternFillType,
        'FILL'
      )
      const image: Fill = {
        type: 'IMAGE',
        visible,
        opacity,
        blendMode: blend,
        color: { ...BLACK },
        imageHash: hash,
        imageScaleMode: mode
      }
      // A stretched image is a crop of all of it; a tiled one keeps its scale.
      if (mode === 'CROP') image.imageTransform = IDENTITY
      if (mode === 'TILE') image.scale = source.patternTileScale ?? 1
      return image
    }
    default:
      return null
  }
}

export function fills(style: SketchStyle | undefined, box: Size, images: SketchImages): Fill[] {
  return (style?.fills ?? []).flatMap((fill) => paint(fill, box, images) ?? [])
}

/**
 * The colour variables a style's colour fills and borders use, as bindings of the paints they
 * became: `fills/0/color` for the first fill drawn, counting only the fills that draw.
 */
export function paintBindings(
  style: SketchStyle | undefined,
  box: Size,
  images: SketchImages,
  variables: ReadonlyMap<string, string>
): Record<string, string> {
  const bindings: Record<string, string> = {}
  const bind = (field: 'fills' | 'strokes', sources: readonly PaintSource[]) => {
    let index = 0
    for (const source of sources) {
      if (!paint(source, box, images)) continue
      const kind = lookup<FileFormat.FillType, string>(FILL_KINDS, source.fillType, 'none')
      const swatch = kind === 'color' ? source.color.swatchID : undefined
      const variable = swatch ? variables.get(swatch) : undefined
      if (variable) bindings[`${field}/${index}/color`] = variable
      index++
    }
  }
  bind('fills', style?.fills ?? [])
  bind('strokes', style?.borders ?? [])
  return bindings
}

const ALIGNS = { 0: 'CENTER', 1: 'INSIDE', 2: 'OUTSIDE' } as const satisfies Record<
  FileFormat.BorderPosition,
  Stroke['align']
>

const CAPS = { 0: 'NONE', 1: 'ROUND', 2: 'SQUARE' } as const satisfies Record<
  FileFormat.LineCapStyle,
  StrokeCap
>

const JOINS = { 0: 'MITER', 1: 'ROUND', 2: 'BEVEL' } as const satisfies Record<
  FileFormat.LineJoinStyle,
  StrokeJoin
>

export function strokes(style: SketchStyle | undefined, box: Size, images: SketchImages): Stroke[] {
  const options = style?.borderOptions
  const line = {
    cap: lookup<FileFormat.LineCapStyle, StrokeCap>(CAPS, options?.lineCapStyle, 'NONE'),
    join: lookup<FileFormat.LineJoinStyle, StrokeJoin>(JOINS, options?.lineJoinStyle, 'MITER'),
    ...(options?.dashPattern.length ? { dashPattern: [...options.dashPattern] } : {})
  } satisfies Partial<Stroke>
  return (style?.borders ?? []).flatMap((border) => {
    const fill = paint(border, box, images)
    if (!fill) return []
    const align = lookup<FileFormat.BorderPosition, Stroke['align']>(
      ALIGNS,
      border.position,
      'CENTER'
    )
    return { ...fill, ...line, weight: border.thickness, align }
  })
}

function shadow(
  value: FileFormat.Shadow | FileFormat.InnerShadow,
  type: 'DROP_SHADOW' | 'INNER_SHADOW'
): Effect {
  return {
    type,
    visible: value.isEnabled,
    color: color(value.color),
    offset: { x: value.offsetX, y: value.offsetY },
    radius: value.blurRadius,
    spread: value.spread,
    blendMode: blendMode(value.contextSettings.blendMode),
    ...(type === 'DROP_SHADOW' ? { showShadowBehindNode: false } : {})
  }
}

/** Gaussian and background blurs; Sketch's motion and zoom blurs have no counterpart. */
const BLUR_TYPES = {
  0: 'LAYER_BLUR',
  1: 'none',
  2: 'none',
  3: 'BACKGROUND_BLUR'
} as const satisfies Record<FileFormat.BlurType, Effect['type'] | 'none'>

/** A blur; Sketch's radius spreads as twice a blur radius here does (sketchtool 2025.3). */
function blur(value: FileFormat.Blur): Effect | null {
  const type = lookup<FileFormat.BlurType, Effect['type'] | 'none'>(BLUR_TYPES, value.type, 'none')
  if (type === 'none') return null
  return {
    type,
    visible: value.isEnabled,
    color: { ...BLACK },
    offset: { x: 0, y: 0 },
    radius: (value.radius ?? 0) * 2,
    spread: 0
  }
}

export function effects(style: SketchStyle | undefined): Effect[] {
  if (!style) return []
  const blurs = style.blurs ?? (style.blur ? [style.blur] : [])
  return [
    ...(style.shadows ?? []).map((value) =>
      shadow(value, value.isInnerShadow ? 'INNER_SHADOW' : 'DROP_SHADOW')
    ),
    ...(style.innerShadows ?? []).map((value) => shadow(value, 'INNER_SHADOW')),
    ...blurs.flatMap((value) => blur(value) ?? [])
  ]
}
