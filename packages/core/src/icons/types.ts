import type { Fill, MaskType, Stroke, VectorNetwork, WindingRule } from '@open-pencil/scene-graph'
import type { IconOptions, IconPaint } from '@open-pencil/scene-graph/icons'

/** One path of an icon, in the icon's box, with the paints SVG import gives it. */
export interface IconPath {
  vectorNetwork: VectorNetwork
  fills: Fill[]
  strokes: Stroke[]
  /** The paints drawn in `currentColor`, which take the icon's color when it is placed. */
  tint: IconPaint[]
}

export interface IconData {
  prefix: string
  name: string
  width: number
  height: number
  paths: IconPath[]
  /** How a set we draw ourselves drew it, every option filled in; none for Iconify icons. */
  options?: IconOptions
}

/**
 * A control for how a set's icons are drawn: a range, such as a font axis, a choice, or a color
 * as `#RRGGBB`. One with `when` applies only while another option has that value, as a palette's
 * colors do while the rendering is palette.
 */
export type IconOption = (
  | { key: string; name: string; min: number; max: number; default: number; step: number }
  | { key: string; name: string; values: readonly string[]; default: string }
  | { key: string; name: string; color: true; default: string }
) & { when?: { key: string; value: string } }

export interface IconSearchResult {
  icons: string[]
  total: number
  collections: Record<string, { name: string; total: number; category?: string }>
}

/** An icon set: what a picker shows to choose one. */
export interface IconCollection {
  /** The set's part of an icon name, such as `lucide`. */
  prefix: string
  name: string
  total: number
  category: string | null
  /** The license's title, such as `MIT`. */
  license: string | null
  /** Drawn in the set's own colors, which an icon color does not change. */
  multicolor: boolean
  /** How the set's icons can be drawn, for a set we draw ourselves. */
  options?: readonly IconOption[]
  /**
   * Listed only to say why this host cannot draw the set: `host` when it never can, such as SF
   * Symbols outside the Mac app, and `system` when its system is too old. Such a set has no icons.
   */
  unavailable?: 'host' | 'system'
}

export interface IconPathInfo {
  d: string
  fill: string | null
  stroke: string | null
  strokeWidth: number
  strokeCap: string
  strokeJoin: string
  fillRule: WindingRule
  fillOpacity: number
  strokeOpacity: number
  /** Nested SVG clip regions, ordered from outermost to innermost. */
  clipPaths?: SVGClipPathRegion[]
  /** Raw transform attribute from the source SVG element. */
  transform?: string | null
  /** The `<g>` elements around the shape, outermost first, then the shape itself. */
  elements: SVGElementLayer[]
}

/** An element an import turns into a layer: a group or the shape. */
export interface SVGElementLayer {
  /** Shared by every path drawn inside the same element. */
  key: number
  kind: 'group' | 'shape'
  /** The element's `id`, when it is drawn directly rather than through `<use>`. */
  name: string | null
  opacity: number
  /** False when `visibility` or `display` hides it; Figma imports it as a hidden layer. */
  visible: boolean
  /** The clip region this element adds to `clipPaths`, by index. */
  clip: number | null
  /** The `<mask>` the element shows through, outside its clip. */
  mask: SVGMaskInfo | null
}

/** A `<mask>` as one element refers to it, which places it in that element's user space. */
export interface SVGMaskInfo {
  /** What masks: how opaque the mask's drawing is, or how bright (`mask-type`). */
  type: Extract<MaskType, 'ALPHA' | 'LUMINANCE'>
  /** What the mask draws, in user space or in fractions of the element's box. */
  paths: IconPathInfo[]
  texts: SVGTextInfo[]
  contentUnits: SVGClipPathRegion['units']
  /** The transform into the user space of the element, along whose axes its box is measured. */
  space: string | null
  /** The mask's `x`, `y`, `width`, and `height`, past which it hides everything. */
  region: SVGClipPathRegion | null
  /** False when the `<mask>` itself is hidden, so it masks nothing, as in Figma. */
  visible: boolean
}

/** A stretch of SVG text in one style, such as a `<tspan>` on the same line. */
export interface SVGTextRun {
  text: string
  fill: string | null
  fillOpacity: number
  /** The first family the SVG names that is not a generic one such as `sans-serif`. */
  fontFamily: string | null
  fontSize: number
  fontWeight: number
  italic: boolean
  letterSpacing: number
  textDecoration: 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
}

/** Text that starts at one position: a `<text>`, or a `<tspan>` that moves to a new one. */
export interface SVGTextPiece {
  /** The baseline origin, in the text element's own coordinates. */
  x: number
  y: number
  direction: 'ltr' | 'rtl'
  anchor: 'start' | 'middle' | 'end'
  runs: SVGTextRun[]
}

export interface SVGTextInfo {
  pieces: SVGTextPiece[]
  transform: string | null
  clipPaths?: SVGClipPathRegion[]
  /** As for a path; the last entry is the `<text>` element. */
  elements: SVGElementLayer[]
  /** How many paths come before the text in drawing order. */
  pathIndex: number
}

export type SVGClipPathInfo = Pick<IconPathInfo, 'd' | 'fillRule' | 'transform'> & {
  /** False when `visibility` or `display` hides the shape, which Figma keeps as a hidden layer. */
  visible: boolean
}

export interface SVGClipPathRegion {
  /** The `<clipPath>` element's `id`. */
  id: string
  paths: SVGClipPathInfo[]
  units: 'userSpaceOnUse' | 'objectBoundingBox'
  /** The transform into the user space of what it clips, along whose axes its box is measured. */
  space: string | null
  /** False when the `<clipPath>` itself is hidden: Figma's mask is then hidden and clips nothing. */
  visible: boolean
}
