import { pick } from 'es-toolkit'

import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'

/** Which of a layer's paint lists a paint is set in. */
export type PaintList = 'fills' | 'strokes'

/** What a stroke has beyond its paint. */
const STROKE_FIELDS = [
  'weight',
  'align',
  'cap',
  'join',
  'dashPattern'
] as const satisfies readonly (keyof Stroke)[]

/** What a paint drawn by OpenPencil keeps of the paint it replaced, for switching back. */
const KEPT_PAINT_FIELDS = ['color', 'gradientStops', 'gradientTransform', 'blendMode'] as const

const replaceAt = <T>(items: readonly T[], index: number, item: T) =>
  items.map((existing, at) => (at === index ? item : existing))

/**
 * The node's fills and strokes with paint `index` of `list` shown as `paint`, an image paint of a
 * still frame (`@open-pencil/scene-graph/paints`). Like an image paint it keeps the colour or
 * gradient it replaced, with its opacity, visibility, and blend mode; a stroke keeps its weight and geometry.
 */
export function withStillPaintAt(
  node: Pick<SceneNode, 'fills' | 'strokes'>,
  list: PaintList,
  index: number,
  paint: Fill
): { fills: Fill[]; strokes: Stroke[] } {
  const previous = node[list][index]
  const shown = {
    ...paint,
    ...pick(previous, KEPT_PAINT_FIELDS),
    opacity: previous.opacity,
    visible: previous.visible
  }
  return {
    fills: list === 'fills' ? replaceAt(node.fills, index, shown) : node.fills,
    strokes:
      list === 'strokes'
        ? node.strokes.map((item, at) =>
            at === index ? { ...pick(item, STROKE_FIELDS), ...shown } : item
          )
        : node.strokes
  }
}
