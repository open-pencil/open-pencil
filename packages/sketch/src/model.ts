import type FileFormat from '@sketch-hq/sketch-file-format-ts'

export type { FileFormat }

/**
 * Sketch's published types describe file formats 121 to 146 (Sketch 101). Sketch 2025 writes
 * format 182, which changes the same objects as below; `sketchtool migrate` shows how it rewrites
 * an older file.
 */

/** The corners of a 2025 frame or shape, which replace a rectangle's `fixedRadius` there. */
export interface StyleCorners {
  _class: 'MSImmutableStyleCorners'
  /** One radius for every corner, or four from the top left, clockwise. */
  radii: number[]
  style?: number
  prefersConcentric?: boolean
}

/** A shadow; format 182 lists inner shadows among the shadows, marked as inner. */
export type SketchShadow = FileFormat.Shadow & { isInnerShadow?: boolean }

export type SketchStyle = Omit<FileFormat.Style, 'innerShadows' | 'shadows'> & {
  shadows?: SketchShadow[]
  /** Inner shadows before format 182. */
  innerShadows?: FileFormat.InnerShadow[]
  corners?: StyleCorners
  /** Format 182 lists blurs; earlier formats have the single `blur`. */
  blurs?: FileFormat.Blur[]
}

/**
 * How a 2025 layer sizes along an axis: 0 keeps its size, 1 fits its content, 2 fills what its
 * stack leaves; a layer not set otherwise has 3 and keeps its size.
 */
export type AxisSizing = number

/**
 * A 2025 stack, which lays its layers out in a row (direction 0) or column (1) in the reverse of
 * their order in the file, the first drawn on top. `justifyContent` places them along it: start,
 * centre, end, space between, around, or evenly (0 to 5); `alignItems` across it: start, centre,
 * end, or stretch (0 to 3). `alignContent` places wrapped lines as `justifyContent` places layers.
 */
export interface SketchStackLayout {
  _class: 'MSImmutableFlexGroupLayout'
  flexDirection: number
  justifyContent: number
  alignItems: number
  allGuttersGap: number
  crossAxisGutterGap: number
  wrappingEnabled: boolean
  alignContent: number
}

/**
 * How a stack places one layer: `alignSelf` across it as `alignItems` does, 5 following the stack;
 * a layer that ignores the stack keeps its place, and a hidden one may keep its space.
 */
export interface SketchStackItem {
  _class: 'MSImmutableFlexItem'
  alignSelf: number
  ignoreLayout: boolean
  preserveSpaceWhenHidden: boolean
}

/** How a group lays its layers out: freely, by Smart Layout, or, from Sketch 2025, as a stack. */
export type SketchGroupLayout =
  | FileFormat.FreeformGroupLayout
  | FileFormat.InferredGroupLayout
  | SketchStackLayout

/** Fields format 182 adds to layers, or takes from them. */
interface LayerAdditions {
  style?: SketchStyle
  groupLayout?: SketchGroupLayout
  flexItem?: SketchStackItem
  /** A stack's padding. */
  leftPadding?: number
  topPadding?: number
  rightPadding?: number
  bottomPadding?: number
  /** 1 for a 2025 frame, which takes the place of an artboard; 0 for a group. */
  groupBehavior?: number
  /** 2 when a frame shows what reaches past its edges; 0 and 1 clip, as sketchtool draws them. */
  clippingBehavior?: number
  horizontalSizing?: AxisSizing
  verticalSizing?: AxisSizing
  topLeftCornerRadius?: number
  topRightCornerRadius?: number
  bottomRightCornerRadius?: number
  bottomLeftCornerRadius?: number
}

/** A text layer's box behaviour before format 182, which sizes text by its axes instead. */
interface TextAdditions {
  textBehaviour?: FileFormat.TextBehaviour
}

/** An override's value: Sketch's published types predate colour overrides such as `color:fill-0`. */
export type SketchOverrideValue = FileFormat.OverrideValue['value'] | FileFormat.Color

export type SketchOverride = Omit<FileFormat.OverrideValue, 'value'> & {
  value: SketchOverrideValue
}

/** A container's layers, with the fields format 182 adds; an interface, so the type can recur. */
interface ContainerAdditions {
  layers: SketchLayer[]
}

/** The fields of Sketch's published types that the additions replace. */
type Replaced = 'style' | 'groupLayout'

type WithAdditions<T> = T extends { _class: 'text' }
  ? Omit<T, Replaced | 'textBehaviour'> & LayerAdditions & TextAdditions
  : T extends { _class: 'symbolInstance' }
    ? Omit<T, Replaced | 'overrideValues'> & LayerAdditions & { overrideValues: SketchOverride[] }
    : T extends { layers: unknown }
      ? Omit<T, Replaced | 'layers'> & LayerAdditions & ContainerAdditions
      : T extends unknown
        ? Omit<T, Replaced> & LayerAdditions
        : never

/**
 * A text run's attributes as Sketch writes them: its published types leave out the decoration and
 * case attributes, which runs carry as a text style's encoded attributes do.
 */
export type SketchTextAttributes = FileFormat.StringAttribute['attributes'] &
  Pick<
    FileFormat.TextStyle['encodedAttributes'],
    'underlineStyle' | 'strikethroughStyle' | 'MSAttributedStringTextTransformAttribute'
  >

/** `meta.json` from file format 121 on, whose version Sketch 2025 has taken past the published 146. */
export type SketchMeta = Omit<FileFormat.Meta, 'version'> & { version: number }

/**
 * A font the document's text names. Sketch's published type requires `fontData`, which only a font
 * the document embeds has, and types it as inline data where Sketch writes a reference to the file.
 */
export type SketchFontReference = Omit<FileFormat.FontRef, 'fontData'> & {
  fontData?: Omit<FileFormat.FileRef, '_ref_class'> & { _ref_class: 'MSFontData' }
}

/** A shared layer or text style, by the ID layers name it with. */
export type SketchSharedStyle = Omit<FileFormat.SharedStyle, 'value'> & { value: SketchStyle }

/** A colour variable, by the ID colours name it with. */
export type SketchSwatch = FileFormat.Swatch

/** A layer as any supported format writes it. */
export type SketchLayer = WithAdditions<FileFormat.AnyLayer>

/** A layer of the given `_class`. */
export type SketchLayerOf<C extends SketchLayer['_class']> = Extract<SketchLayer, { _class: C }>

export type SketchPage = SketchLayerOf<'page'>
