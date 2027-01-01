import { mapValues } from 'es-toolkit'

import type { Effect, Fill, TextCase } from '@open-pencil/scene-graph'
import type { KeyframesSpec, PresetSpec, TimelineSpec } from '@open-pencil/scene-graph/motion'
import type { Color } from '@open-pencil/scene-graph/primitives'

import type { ComponentProperty } from './components/properties'
import type {
  DESIGN_JSX_SHAPE_ARTWORK_PROPERTY_NAMES,
  DESIGN_JSX_TEXT_PROPERTY_NAMES
} from './definitions'
import type { LayerRef } from './refs'
import type { DesignMode, DesignVariable } from './variables'

export interface TreeNode {
  type: string
  props: Record<string, unknown>
  children: (TreeNode | string)[]
  /** Where the element was written, when the source is known. */
  source?: { line: number }
}

/** A fragment (`<>…</>`) groups siblings without creating a node of its own. */
export const FRAGMENT = ''

function inlineFragments(children: (TreeNode | string)[]): (TreeNode | string)[] {
  return children.flatMap((child) =>
    typeof child !== 'string' && child.type === FRAGMENT ? child.children : [child]
  )
}

export function isTreeNode(x: unknown): x is TreeNode {
  if (x === null || typeof x !== 'object') return false
  return (
    'type' in x &&
    typeof x.type === 'string' &&
    'props' in x &&
    'children' in x &&
    Array.isArray(x.children)
  )
}

type FunctionComponent = (props: Record<string, unknown>) => unknown

interface ReactElement {
  type: unknown
  props: Record<string, unknown>
}

function isReactElement(x: unknown): x is ReactElement {
  return x !== null && typeof x === 'object' && 'type' in x && 'props' in x
}

/**
 * Resolve any element-like value (ReactElement, TreeNode, function component)
 * into a TreeNode. Handles recursive function components up to depth 100.
 */
export function resolveToTree(element: unknown, depth = 0): TreeNode | null {
  if (depth > 100) throw new Error('Component resolution depth exceeded')
  if (element == null) return null
  if (isTreeNode(element)) return element
  if (!isReactElement(element)) return null

  if (typeof element.type === 'function') {
    const component = element.type as FunctionComponent
    return resolveToTree(component(element.props), depth + 1)
  }

  if (typeof element.type === 'string') {
    const children: (TreeNode | string)[] = []
    const elChildren = element.props.children
    if (elChildren != null) {
      const childArray = Array.isArray(elChildren) ? elChildren : [elChildren]
      for (const child of childArray.flat()) {
        if (child == null) continue
        if (typeof child === 'string' || typeof child === 'number') {
          children.push(String(child))
        } else {
          const resolved = resolveToTree(child, depth + 1)
          if (resolved) children.push(resolved)
        }
      }
    }
    const { children: _, ...props } = element.props
    return {
      type: element.type,
      props: withSlotTrees(element.type, props),
      children: inlineFragments(children)
    }
  }

  return null
}

/** The tree type `<Instance>` renders as. */
const INSTANCE = 'instance'

/**
 * Props with each element an `<Instance>` gives a slot by name, `Body={<Text />}`, resolved to
 * its tree, as children are: every pass that walks the tree then sees it.
 */
function withSlotTrees(type: string, props: Record<string, unknown>): Record<string, unknown> {
  if (type !== INSTANCE) return props
  return mapValues(props, (value) =>
    isReactElement(value) ? (resolveToTree(value) ?? value) : value
  )
}

/** The elements an `<Instance>` gives its slots by name, as `Body={<Text />}` does. */
export function slotElements(tree: TreeNode): Array<[name: string, element: TreeNode]> {
  if (tree.type !== INSTANCE) return []
  return Object.entries(tree.props).filter((entry): entry is [string, TreeNode] =>
    isTreeNode(entry[1])
  )
}

/** The elements written under `tree`: its children, and those it gives slots by name. */
export function childElements(tree: TreeNode): TreeNode[] {
  return [...tree.children.filter(isTreeNode), ...slotElements(tree).map(([, element]) => element)]
}

function resolveChild(child: unknown): TreeNode | string | null {
  if (child == null) return null
  if (typeof child === 'string' || typeof child === 'number') return String(child)
  return resolveToTree(child)
}

export function node(
  type: string,
  props: { children?: unknown; [key: string]: unknown }
): TreeNode {
  const { children, ...rest } = props
  const processed = [children]
    .flat(Infinity)
    .map(resolveChild)
    .filter((c): c is TreeNode | string => c !== null)
  return { type, props: withSlotTrees(type, rest), children: inlineFragments(processed) }
}

export type PaintProp = string | Color | Fill | DesignVariable

export type StyleProps = {
  flex?: 'row' | 'col' | 'column'
  flow?: 'auto' | 'ltr' | 'rtl'
  dir?: 'auto' | 'ltr' | 'rtl'
  gap?: number | DesignVariable
  wrap?: boolean
  rowGap?: number | DesignVariable
  columnGap?: number | DesignVariable
  justify?: 'start' | 'end' | 'center' | 'between'
  justifyContent?: 'start' | 'end' | 'center' | 'between'
  items?: 'start' | 'end' | 'center' | 'stretch' | 'baseline'
  align?: 'start' | 'end' | 'center' | 'stretch' | 'baseline'
  alignItems?: 'start' | 'end' | 'center' | 'stretch' | 'baseline'
  grow?: number

  /** Pixels, `'hug'`, `'fill'`, or a share: `'50%'` of the parent, `'100vw'` of the viewport. */
  w?: number | 'fill' | 'hug' | `${number}%` | `${number}vw` | DesignVariable
  /** Pixels, `'hug'`, `'fill'`, or a share: `'50%'` of the parent, `'100vh'` of the viewport. */
  h?: number | 'fill' | 'hug' | `${number}%` | `${number}vh` | DesignVariable
  minW?: number
  maxW?: number
  minH?: number
  maxH?: number

  x?: number
  y?: number

  p?: number | DesignVariable
  px?: number | DesignVariable
  py?: number | DesignVariable
  pt?: number | DesignVariable
  pr?: number | DesignVariable
  pb?: number | DesignVariable
  pl?: number | DesignVariable

  bg?: PaintProp
  fill?: PaintProp
  fills?: PaintProp[]
  stroke?: PaintProp
  strokeWidth?: number | DesignVariable
  strokeAlign?: 'inside' | 'outside' | 'center'
  strokeDash?: number[] | boolean
  dashPattern?: number[]
  rounded?: number | DesignVariable
  roundedTL?: number | DesignVariable
  roundedTR?: number | DesignVariable
  roundedBL?: number | DesignVariable
  roundedBR?: number | DesignVariable
  cornerSmoothing?: number
  opacity?: number | DesignVariable
  blendMode?: string
  mask?: boolean | 'alpha' | 'luminance' | 'vector'
  rotate?: number
  rotation?: number
  /** Leans the layer's y axis by this many degrees, before it turns; both axes keep their length. */
  skew?: number
  /**
   * Turns the layer out of the plane, as the functions of CSS `transform` that do:
   * `translateZ(20px) rotateX(30deg) rotateY(-20deg)`.
   */
  transform3d?: string
  /** Where `transform3d` turns the layer about, as CSS `transform-origin`: its centre by default. */
  transformOrigin?: string
  /** Whether the layer shows once it faces away. */
  backface?: 'hidden' | 'visible'
  /** How far away the frame's layers are seen from, in pixels, as CSS `perspective`. */
  perspective?: number
  /** Where they are seen from, as CSS `perspective-origin`: the frame's centre by default. */
  perspectiveOrigin?: string
  /** Whether the frame's layers share one 3D space, nearer ones covering farther ones. */
  preserve3d?: boolean
  /** Reflects the layer across its vertical centre line, after it turns. */
  flipX?: boolean
  /** Reflects the layer across its horizontal centre line, after it turns. */
  flipY?: boolean
  overflow?: 'hidden' | 'visible'
  shadow?: string
  blur?: number
  effects?: Effect[]
  /**
   * Keyframes by the field they animate: a layer field (`opacity`), a motion field
   * (`translationX`, `rotation`, `scale`), or a paint's or effect's (`fills/0/color`), each a
   * list of `{ time, value, easing }` in seconds, or `{ operation, keyframes }`.
   */
  keyframes?: KeyframesSpec
  /** The motion presets the layer applies, each with its start and the settings it changes. */
  presets?: PresetSpec[]
  /** On a frame: how its timeline plays, `{ duration, loop, autoplay }`. */
  timeline?: TimelineSpec

  size?: number | DesignVariable
  fontSize?: number | DesignVariable
  /** Pixels, or a percent of the font size such as `'150%'`. */
  lineHeight?: number | `${number}%` | 'auto' | DesignVariable
  /** Pixels, or a percent of the font size such as `'5%'`. */
  letterSpacing?: number | `${number}%` | DesignVariable
  /** OpenType features on or off by tag, as CSS's `font-feature-settings`: `{ tnum: true }`. */
  fontFeatures?: Record<string, boolean>
  /** Variable-font axis values by tag, as CSS's `font-variation-settings`: `{ wght: 650 }`. */
  fontVariations?: Record<string, number>
  /** The language the text is in, as a BCP 47 tag such as `de` or `sr-Latn`. */
  lang?: string | null
  /**
   * Whether a variable font's optical size follows the font size (`auto`, the default) or takes
   * the `opsz` in `fontVariations` (`none`), as CSS's `font-optical-sizing`.
   */
  fontOpticalSizing?: 'auto' | 'none'
  font?: string
  fontFamily?: string
  weight?: number | 'bold' | 'medium' | 'normal'
  fontWeight?: number | 'bold' | 'medium' | 'normal'
  color?: PaintProp
  text?: string | ComponentProperty<string>
  characters?: string
  textAlign?: 'left' | 'center' | 'right' | 'justified'
  textAlignHorizontal?: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textHorizontalAlignment?: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textAlignVertical?: 'TOP' | 'CENTER' | 'BOTTOM'
  textVerticalAlignment?: 'TOP' | 'CENTER' | 'BOTTOM'
  textAutoResize?: 'none' | 'width' | 'height'
}

type CommonProps = {
  name?: string
  key?: string | number
  children?: unknown
  bind?: Record<string, unknown>
  visible?: boolean | ComponentProperty<boolean>
  /** The modes the layer shows collections in, as the Appearance panel sets them. */
  mode?: DesignMode | DesignMode[]
  [key: string]: unknown
}

export type BaseProps = StyleProps & CommonProps & { properties?: never }

/** An `<Ellipse>`'s arc: angles in degrees, clockwise from three o'clock, and its hole. */
export type EllipseProps = {
  startAngle?: number
  endAngle?: number
  /** The hole as a share of the ellipse, from 0 (none) to 1. */
  innerRadius?: number
}
/** A `<Star>`'s points, and its inner radius as a share of the outer one. */
export type StarProps = {
  points?: number
  innerRadius?: number
}

/** A `<Polygon>`'s number of sides. */
export type PolygonProps = {
  pointCount?: number
}

/** A `<Vector>`'s path, in SVG's syntax as `d` or as Figma's `vectorPaths`. */
export type VectorProps = {
  /** Path data as SVG writes it, filled under `fillRule`; an open subpath fills only without a stroke. */
  d?: string
  fillRule?: 'nonzero' | 'evenodd'
  /** Paths with their own winding rules, as export writes them; `NONE` draws an open path. */
  paths?: Array<{ windingRule: 'NONZERO' | 'EVENODD' | 'NONE'; data: string }>
}
export type TextProps = BaseProps

/** A `<Span>`'s props: the character styles of `<Text>`, under the same names, and a link. */
export type SpanProps = Pick<
  StyleProps,
  | 'size'
  | 'fontSize'
  | 'font'
  | 'fontFamily'
  | 'weight'
  | 'fontWeight'
  | 'color'
  | 'fill'
  | 'fills'
  | 'lineHeight'
  | 'letterSpacing'
  | 'fontFeatures'
  | 'fontVariations'
  | 'lang'
> & {
  key?: string | number
  style?: Record<string, unknown>
  italic?: boolean
  textDecoration?: 'none' | 'underline' | 'strikethrough'
  textDecorationStyle?: 'solid' | 'dotted' | 'wavy'
  textDecorationColor?: string | Color | Fill
  textDecorationThickness?: number | `${number}%` | 'auto'
  textUnderlineOffset?: number | `${number}%` | 'auto'
  textDecorationSkipInk?: boolean
  textCase?: Lowercase<TextCase>
  /** The URL the characters link to. */
  href?: string
  children?: unknown
}

/**
 * A `<Paragraph>`'s props: a list item at `level` 1–5, a checklist item `checked` or not, or a
 * plain paragraph, and its spacing.
 */
export type ParagraphProps = {
  key?: string | number
  list?: 'ordered' | 'unordered' | 'checklist'
  checked?: boolean
  level?: number
  spacing?: number
  listSpacing?: number
  indent?: number
  children?: unknown
}

export type ComponentProps = BaseProps

/** The style props an instance does not read, whose names its component's properties may have. */
type ComponentNamedProp =
  | (typeof DESIGN_JSX_TEXT_PROPERTY_NAMES)[number]
  | (typeof DESIGN_JSX_SHAPE_ARTWORK_PROPERTY_NAMES)[number]

export type InstanceProps = Omit<StyleProps, ComponentNamedProp> &
  CommonProps & {
    component?: string
    componentId?: string
    of?: string | LayerRef | ComponentProperty<string | LayerRef>
    /** Show the instance's own properties on instances of the component it is in, as Figma does. */
    exposed?: boolean
    /** Values by property ID or name, or an exposed nested instance's values by its name. */
    properties?: Record<
      string,
      string | boolean | number | LayerRef | Record<string, string | boolean | number>
    >
  }
