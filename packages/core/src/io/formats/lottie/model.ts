// The part of the Lottie format (https://lottie.github.io/lottie-spec/1.0/) the exporter writes,
// by the format's own short keys.

/** A two-dimensional point or vector, `[x, y]`. */
export type LottiePoint = [number, number]

/** One closed or open contour: its vertices, and each vertex's tangents relative to it. */
export interface LottieBezier {
  c: boolean
  v: LottiePoint[]
  i: LottiePoint[]
  o: LottiePoint[]
}

/** What a property holds: a number, a list of numbers, or a contour. */
export type LottieValue = number | number[] | LottieBezier

/** A keyframe's tangent: one control point coordinate for every dimension, or one for all. */
export interface LottieTangent {
  x: number | number[]
  y: number | number[]
}

/**
 * A value at a frame. `o` and `i` shape the stretch to the next keyframe as a cubic Bézier from
 * (0, 0) to (1, 1); `h` holds the value until it. The last keyframe holds only its value.
 */
export interface LottieKeyframe<T extends LottieValue = LottieValue> {
  t: number
  s: T extends number ? number[] : T extends LottieBezier ? LottieBezier[] : T
  o?: LottieTangent
  i?: LottieTangent
  h?: 1
}

/** A property that keeps one value, or changes by keyframes. */
export type LottieProperty<T extends LottieValue = LottieValue> =
  | { a: 0; k: T }
  | { a: 1; k: LottieKeyframe<T>[] }

export interface LottieTransform {
  a: LottieProperty<number[]>
  p: LottieProperty<number[]>
  s: LottieProperty<number[]>
  r: LottieProperty<number>
  o: LottieProperty<number>
}

export interface LottieShapeTransform extends LottieTransform {
  ty: 'tr'
}

export interface LottieGroupShape {
  ty: 'gr'
  nm?: string
  it: LottieShape[]
}

export interface LottiePathShape {
  ty: 'sh'
  ks: LottieProperty<LottieBezier>
}

export interface LottieRectShape {
  ty: 'rc'
  /** Centre. */
  p: LottieProperty<number[]>
  s: LottieProperty<number[]>
  r: LottieProperty<number>
}

export interface LottieEllipseShape {
  ty: 'el'
  /** Centre. */
  p: LottieProperty<number[]>
  s: LottieProperty<number[]>
}

/** Nonzero (1) or even-odd (2). */
export type LottieFillRule = 1 | 2

export interface LottieFillShape {
  ty: 'fl'
  /** `[r, g, b]` from 0 to 1. */
  c: LottieProperty<number[]>
  /** 0 to 100. */
  o: LottieProperty<number>
  r: LottieFillRule
}

/**
 * Gradient stops as one list: `p` colour stops as `offset, r, g, b`, then, when any stop is
 * translucent, as many `offset, alpha` pairs.
 */
export interface LottieGradientStops {
  p: number
  k: LottieProperty<number[]>
}

export interface LottieGradient {
  o: LottieProperty<number>
  /** Linear (1) or radial (2). */
  t: 1 | 2
  /** Start point, or a radial gradient's centre. */
  s: LottieProperty<number[]>
  /** End point, or a point on a radial gradient's circle. */
  e: LottieProperty<number[]>
  g: LottieGradientStops
}

export interface LottieGradientFillShape extends LottieGradient {
  ty: 'gf'
  r: LottieFillRule
}

/** Butt (1), round (2), or square (3). */
export type LottieLineCap = 1 | 2 | 3
/** Miter (1), round (2), or bevel (3). */
export type LottieLineJoin = 1 | 2 | 3

export interface LottieDash {
  /** A dash (`d`), a gap (`g`), or the pattern's offset (`o`). */
  n: 'd' | 'g' | 'o'
  v: LottieProperty<number>
}

interface LottieStrokeStyle {
  w: LottieProperty<number>
  lc: LottieLineCap
  lj: LottieLineJoin
  ml?: number
  d?: LottieDash[]
}

export interface LottieStrokeShape extends LottieStrokeStyle {
  ty: 'st'
  c: LottieProperty<number[]>
  o: LottieProperty<number>
}

export interface LottieGradientStrokeShape extends LottieGradient, LottieStrokeStyle {
  ty: 'gs'
}

/** How much of the paths before it a stroke draws, as percentages, and turned by `o` degrees. */
export interface LottieTrimShape {
  ty: 'tm'
  s: LottieProperty<number>
  e: LottieProperty<number>
  o: LottieProperty<number>
  /** Trims every path as one (1) or each on its own (2). */
  m: 1 | 2
}

export type LottieShape =
  | LottieGroupShape
  | LottiePathShape
  | LottieRectShape
  | LottieEllipseShape
  | LottieFillShape
  | LottieGradientFillShape
  | LottieStrokeShape
  | LottieGradientStrokeShape
  | LottieTrimShape
  | LottieShapeTransform

/** A mask the layer shows through: added, within its path. */
export interface LottieMask {
  mode: 'a'
  inv: false
  pt: LottieProperty<LottieBezier>
  o: LottieProperty<number>
  x: LottieProperty<number>
}

/** One value of a layer effect: a number (0), an angle (1), a colour (2), a checkbox (4) or a choice (7). */
export interface LottieEffectValue {
  ty: 0 | 1 | 2 | 4 | 7
  nm: string
  v: LottieProperty<number> | LottieProperty<number[]>
}

/**
 * A layer effect, its values by position as After Effects lists them: a drop shadow (25) or a
 * Gaussian blur (29).
 */
export interface LottieEffect {
  ty: 25 | 29
  nm: string
  en: 1
  ef: LottieEffectValue[]
}

interface LottieLayerBase {
  ind: number
  nm?: string
  parent?: number
  ip: number
  op: number
  st: 0
  ks: LottieTransform
  hasMask?: boolean
  masksProperties?: LottieMask[]
  /** This layer is the alpha matte of the layer under it. */
  td?: 1
  /** This layer shows through the alpha of the matte above it. */
  tt?: 1
  /** Effects drawn on the layer, in order, each on what the one before it gave. */
  ef?: LottieEffect[]
}

export interface LottiePrecompLayer extends LottieLayerBase {
  ty: 0
  refId: string
  w: number
  h: number
}

export interface LottieImageLayer extends LottieLayerBase {
  ty: 2
  refId: string
}

export interface LottieNullLayer extends LottieLayerBase {
  ty: 3
}

export interface LottieShapeLayer extends LottieLayerBase {
  ty: 4
  shapes: LottieShape[]
}

export type LottieLayer = LottiePrecompLayer | LottieImageLayer | LottieNullLayer | LottieShapeLayer

export interface LottiePrecompAsset {
  id: string
  nm?: string
  layers: LottieLayer[]
}

/** An image embedded as a data URL. */
export interface LottieImageAsset {
  id: string
  w: number
  h: number
  /** The folder `p` is in, empty for an embedded picture. */
  u: string
  /** The picture's file name, or the picture itself as a data URL when embedded. */
  p: string
  /** Whether `p` holds the picture itself (1) or names a file (0). */
  e: 0 | 1
}

export type LottieAsset = LottiePrecompAsset | LottieImageAsset

/** A Lottie animation: its frame rate, first and last frames, size, assets, and layers top first. */
export interface LottieAnimation {
  v: string
  nm?: string
  fr: number
  ip: number
  op: number
  w: number
  h: number
  assets: LottieAsset[]
  layers: LottieLayer[]
}
