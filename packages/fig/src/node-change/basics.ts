import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import type { Matrix } from '@open-pencil/scene-graph/primitives'

/** The record types Figma names otherwise than the Scene Graph, or keeps as a plain frame. */
const FIGMA_TYPES: Readonly<Partial<Record<SceneNode['type'], string>>> = {
  POLYGON: 'REGULAR_POLYGON',
  GROUP: 'FRAME',
  COMPONENT: 'SYMBOL',
  COMPONENT_SET: 'FRAME',
  SPEC: 'FRAME',
  CANVAS: 'RECTANGLE'
}

export function mapToFigmaType(type: SceneNode['type']): string {
  return FIGMA_TYPES[type] ?? type
}

/** Figma's matrix for a layer is the Scene Graph's own placement, pivot and reflections included. */
export function computeExportTransform(node: SceneNode): Matrix {
  const [m00, m01, m02, m10, m11, m12] = getNodeLocalMatrix(node)
  return { m00, m01, m02, m10, m11, m12 }
}

/** `.fig` stores numbers as float32, so two numbers meet at that precision, not as doubles. */
export function sameFloat32(a: number, b: number): boolean {
  return Math.fround(a) === Math.fround(b)
}

/**
 * A number a record stored as float32, as the shortest decimal that stores the same: 0.17 rather
 * than 0.17000000178813934, as Figma's panels show it.
 */
export function float32Decimal(value: number): number {
  const stored = Math.fround(value)
  for (let digits = 1; digits < 10; digits++) {
    const decimal = Number(stored.toPrecision(digits))
    if (Math.fround(decimal) === stored) return decimal
  }
  return value
}
