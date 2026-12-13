import * as v from 'valibot'

const binaryValueSchema = v.object({
  property: v.string(),
  on: v.optional(v.string()),
  off: v.optional(v.string())
})

/** The control a set's variants are, bound by property names, as `set_behaviour` takes it. */
const kitBehaviourSchema = v.object({
  values: v.optional(v.record(v.string(), v.union([v.string(), binaryValueSchema]))),
  numbers: v.optional(
    v.record(
      v.string(),
      v.object({
        min: v.optional(v.number()),
        max: v.optional(v.number()),
        step: v.optional(v.number()),
        default: v.optional(v.number())
      })
    )
  ),
  states: v.optional(v.string())
})

/** A variant property's value for a use, fixed or read from an attribute of what it rendered. */
const kitVariantValueSchema = v.union([
  v.string(),
  v.object({ attribute: v.string(), values: v.record(v.string(), v.string()) })
])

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
  /** Whether each variant is drawn in every interaction state, `disabled` set for Disabled. */
  states: v.optional(v.boolean(), false),
  behaviour: v.optional(kitBehaviourSchema),
  /** The Reka UI element the variant's root is drawn as, such as `Button.Root`. */
  element: v.optional(v.string()),
  /** The Reka UI namespace whose root and parts the story renders, such as `Switch`. */
  reka: v.optional(v.string()),
  /** The element the variant's marks go on, by selector; the first element rendered without one. */
  root: v.optional(v.string()),
  /** The size of each variant's cell on the page. */
  cell: v.object({ width: v.number(), height: v.number() }),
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
