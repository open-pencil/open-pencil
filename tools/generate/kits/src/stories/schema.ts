import * as v from 'valibot'

import { behaviourSpecSchema } from '@open-pencil/scene-graph/behaviours'

import { kitVariantValueSchema } from '../schema'

/**
 * The control a set's variants are, bound by property names as a behaviour spec binds them, its
 * states the name of the property that draws them.
 */
const kitBehaviourSchema = v.object({
  values: behaviourSpecSchema.entries.values,
  numbers: behaviourSpecSchema.entries.numbers,
  states: v.optional(v.string())
})

/**
 * What a story declares under `parameters.openpencil` to be drawn as a set of a kit: which of its
 * args become variant properties and under what names, whether it draws interaction states, the
 * control it is, and where inside what it renders its marks go.
 */
export const kitStorySchema = v.object({
  /** The set's name; the story title's last segment without one. */
  set: v.optional(v.string()),
  /** Each arg that becomes a variant property, by the property's name, in order. */
  variants: v.optional(v.record(v.string(), v.string()), {}),
  /**
   * Whether each variant is drawn in every interaction state, or in these, as columns:
   * `disabled` is set for Disabled.
   */
  states: v.optional(
    v.union([
      v.boolean(),
      v.array(v.picklist(['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']))
    ]),
    false
  ),
  /** An arg of `variants` whose options are drawn as columns, in place of the states. */
  columns: v.optional(v.string()),
  /** The order of the variant properties, where it is not that of `variants` with State last. */
  order: v.optional(v.array(v.string())),
  /** Properties every variant has, such as `Type: 'Default'` for a set of one. */
  properties: v.optional(v.record(v.string(), v.string()), {}),
  /** Where a variant sits in its cell: in the middle, or at its top, as an overlay's does. */
  align: v.optional(v.picklist(['start', 'center'])),
  behaviour: v.optional(kitBehaviourSchema),
  /** The Reka UI element the variant's root is drawn as, such as `Button.Root`. */
  element: v.optional(v.string()),
  /**
   * The Reka UI element the variant is, which marks itself and its parts, such as `Switch` (its
   * root) or `RadioGroup.Item`.
   */
  reka: v.optional(v.string()),
  /** The element the variant's marks go on, by selector; the first element rendered without one. */
  root: v.optional(v.string()),
  /** The size of each variant's cell on the page; the variants wrap side by side without one. */
  cell: v.optional(v.object({ width: v.number(), height: v.number() })),
  /** Each text property, by name, and the element whose text it is, by selector. */
  text: v.optional(v.record(v.string(), v.string()), {}),
  /** Uses of another set the story renders, by selector, each an instance of one of its variants. */
  instances: v.optional(
    v.array(
      v.object({
        selector: v.string(),
        of: v.string(),
        variant: v.optional(v.record(v.string(), kitVariantValueSchema))
      })
    ),
    []
  )
})

export type KitStory = v.InferOutput<typeof kitStorySchema>
