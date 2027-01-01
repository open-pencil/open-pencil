/** What every 3D transform holds, whichever way it says where the layer goes. */
interface Transform3dSettings {
  /** Whether the layer shows when it is turned away, as CSS `backface-visibility`. */
  backfaceVisible: boolean
  /** Whether the transform applies; one turned off keeps its settings. */
  visible: boolean
}

/**
 * A move in depth, then a turn about each axis, in the order CSS reads `translateZ() rotateX()
 * rotateY() rotateZ()`. Lengths are in pixels and angles in degrees.
 */
export interface FixedOrderTransform3d extends Transform3dSettings {
  type: 'FIXED_ORDER'
  translateZ: number
  rotateX: number
  rotateY: number
  rotateZ: number
}

/** One function of a `FREEFORM` transform, as the CSS function of the same name. */
export type Transform3dFunction =
  /** Sixteen numbers, row by row, which CSS `matrix3d()` lists column by column. */
  | { type: 'MATRIX_3D'; matrix: number[] }
  | { type: 'PERSPECTIVE'; distance: number }
  | { type: 'TRANSLATE_Z'; offset: number }
  | { type: 'ROTATE_X' | 'ROTATE_Y' | 'ROTATE_Z'; angle: number }

/** Functions in the order CSS lists them, for a transform the fixed order cannot say. */
export interface FreeformTransform3d extends Transform3dSettings {
  type: 'FREEFORM'
  functions: Transform3dFunction[]
}

/**
 * How a layer turns out of the plane, inside its own position, turn, skew, and flips. It changes
 * where the layer is drawn, never its layout or bounds, as in CSS and Figma.
 */
export type Transform3d = FixedOrderTransform3d | FreeformTransform3d

/** An offset from a layer's left or top edge, in pixels or a percent of its width or height. */
export interface TransformOriginAxis {
  unit: 'PERCENT' | 'PIXELS'
  value: number
}

/** A point of a layer, as CSS `transform-origin` and `perspective-origin` give one. */
export interface TransformOrigin {
  x: TransformOriginAxis
  y: TransformOriginAxis
}

/** The space a container's layers turn in. */
export interface Scene3d {
  /** The viewer's distance in pixels, as CSS `perspective`; below zero there is none. */
  perspective: number
  /** Where the viewer looks from, or null for the container's centre. */
  perspectiveOrigin: TransformOrigin | null
  /**
   * Whether the layers share one space, sorted by depth, as CSS `transform-style: preserve-3d`,
   * rather than each being flattened into the container.
   */
  preserve3d: boolean
  /** Whether the perspective applies; one turned off keeps its distance. */
  visible: boolean
}
