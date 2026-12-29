import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

/** The two directions a grid's tracks run in, with the fields each keeps in the scene and a record. */
export const GRID_AXES = {
  column: {
    tracks: 'gridTemplateColumns',
    order: 'gridColumns',
    sizing: 'gridColumnsSizing',
    gap: 'gridColumnGap',
    anchor: 'gridColumnAnchor',
    span: 'gridColumnSpan',
    cellSpan: 'columnSpan'
  },
  row: {
    tracks: 'gridTemplateRows',
    order: 'gridRows',
    sizing: 'gridRowsSizing',
    gap: 'gridRowGap',
    anchor: 'gridRowAnchor',
    span: 'gridRowSpan',
    cellSpan: 'rowSpan'
  }
} as const

export type GridAxis = keyof typeof GRID_AXES
export const GRID_AXIS_NAMES = ['column', 'row'] as const satisfies readonly GridAxis[]

/** What a grid's own record keeps of it. */
export const GRID_FRAME_FIELDS = [
  ...GRID_AXIS_NAMES.flatMap((axis) => {
    const { order, sizing, gap } = GRID_AXES[axis]
    return [order, sizing, gap] as const
  }),
  'gridAutoTracks',
  'gridReflowEnabled'
] as const satisfies readonly (keyof NodeChange)[]

/** What the record of a layer in a grid keeps of its cell. */
export const GRID_CELL_FIELDS = [
  ...GRID_AXIS_NAMES.flatMap((axis) => [GRID_AXES[axis].anchor, GRID_AXES[axis].span] as const),
  'gridChildHorizontalAlign',
  'gridChildVerticalAlign'
] as const satisfies readonly (keyof NodeChange)[]
