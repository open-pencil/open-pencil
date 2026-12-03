import type { KitBehaviour, KitCell, KitComponentProps, KitMarks } from '#kits/kit'
import type { ComponentType, ReactElement } from 'react'

/** A kit component by its export name, from the set's own module or the module `from`. */
export type UI = (name: string, from?: string) => ComponentType<KitComponentProps>

/**
 * A component's set: its variants, or, when they vary by state, a row of cells of one size per
 * `rows` label, one cell per state.
 */
export interface SetDrawing {
  /** The set's name, when it is not the component's own, as a group's item's set is. */
  name?: string
  rows?: string[]
  /** The columns' labels, one cell each: the interaction states unless given. */
  columns?: readonly string[]
  cell?: KitCell
  /** Where a variant sits in its cell: in the middle, or at the top for an overlay's. */
  align?: 'start' | 'center'
  variants: ReactElement[]
}

/** How a module's component is drawn as one set or several. */
export type DrawSet = (ui: UI, marks: KitMarks) => SetDrawing | SetDrawing[]

/** A control's checked or pressed value, bound to its `Checked` or `Pressed` variants. */
export const checked = (property: string): KitBehaviour => ({
  values: { value: { property, on: 'On', off: 'Off' } },
  states: 'State'
})

/** Every value of each property, combined in order, as one label per row. */
export const rowsOf = (...properties: (readonly string[])[]): string[] =>
  properties.reduce<string[]>(
    (rows, values) =>
      rows.flatMap((row) => values.map((value) => (row ? `${row} · ${value}` : value))),
    ['']
  )
