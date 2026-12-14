export const GRID_AXES = [
  {
    scene: 'gridTemplateColumns',
    order: 'gridColumns',
    sizing: 'gridColumnsSizing',
    gap: 'gridColumnGap',
    align: 'gridChildHorizontalAlign',
    anchor: 'gridColumnAnchor',
    span: 'gridColumnSpan'
  },
  {
    scene: 'gridTemplateRows',
    order: 'gridRows',
    sizing: 'gridRowsSizing',
    gap: 'gridRowGap',
    align: 'gridChildVerticalAlign',
    anchor: 'gridRowAnchor',
    span: 'gridRowSpan'
  }
] as const

export type GridAxis = (typeof GRID_AXES)[number]

/** NodeChange's handwritten type does not yet include all of the layout fields in fig.kiwi. */
export function isGridMode(mode: string | undefined): boolean {
  return mode === 'GRID'
}
