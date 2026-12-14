import { kitComponent, type KitBehaviour, type KitComponentProps } from '#kits/kit'
import type { ComponentType } from 'react'
/**
 * What shadcn/ui's stories share: its components from the modules the kit installed, options
 * labelled as the variants' values read, and the behaviours of controls drawn off and on.
 */
import { modules } from 'virtual:kit-modules'

import { named } from '../variants'

/** A component of shadcn/ui, by its module and its export. */
export const ui = (module: string, name: string): ComponentType<KitComponentProps> =>
  kitComponent(modules, module, name)

/** A select over shadcn's prop values, each labelled as its variant's value reads: `sm` Small. */
export const choice = (values: readonly string[]) => ({
  control: {
    type: 'select',
    labels: Object.fromEntries(values.map((value) => [value, named(value)]))
  },
  options: [...values]
})

/** A control's checked, pressed, or open value, bound to the On and Off variants of `property`. */
export const binary = (property: string, value = 'value', states = true): KitBehaviour => ({
  values: { [value]: { property, on: 'On', off: 'Off' } },
  ...(states ? { states: 'State' } : {})
})

/** Args a story draws a variant with. */
export type Args = Record<string, unknown>
