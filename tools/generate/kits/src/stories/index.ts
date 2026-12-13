import type { HostMarks } from '#kits/dom/host'
import type { KitMarks, KitModules, KitState } from '#kits/kit'
/**
 * A kit drawn from Storybook stories, in any renderer: each CSF 4 story that declares
 * `parameters.openpencil` is a set, its variants every combination of the options its `argTypes`
 * give the args it names, drawn by the story's own render with the story's composed args. A
 * renderer draws a `StoryDrawing` its own way; everything else is shared.
 */
import { cartesianProduct } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { capitalize } from 'es-toolkit/string'
import * as v from 'valibot'

import { kitStorySchema, type KitStory } from './schema'

/** The interaction states a set that draws them shows, in its columns. */
export const KIT_STATES: readonly KitState[] = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']

/** One row of a set: its label, the variant properties it draws, and the args that draw them. */
export interface KitRow {
  label: string
  properties: Record<string, string>
  args: Record<string, unknown>
}

/** What draws a story: its render, which takes its args, else its meta's component. */
export interface StoryDrawing {
  name: string
  render?: (...args: never[]) => unknown
  component?: unknown
}

export interface StorySet {
  name: string
  spec: KitStory
  rows: KitRow[]
  /** The story's own args, which each variant's args are laid over. */
  args: Record<string, unknown>
  drawing: StoryDrawing
}

export interface StoryPage {
  title: string
  description?: string
  sets: StorySet[]
}

/** The parts of a CSF 4 story the kit reads, as `preview.meta().story()` makes it. */
const storySchema = v.object({
  _tag: v.literal('Story'),
  name: v.optional(v.string()),
  input: v.object({ render: v.optional(v.function()) }),
  composed: v.object({
    name: v.string(),
    args: v.record(v.string(), v.unknown()),
    argTypes: v.optional(v.record(v.string(), v.record(v.string(), v.unknown())), {}),
    parameters: v.optional(v.record(v.string(), v.unknown()), {})
  }),
  meta: v.object({
    input: v.object({
      title: v.optional(v.string()),
      component: v.optional(v.unknown()),
      render: v.optional(v.function()),
      parameters: v.optional(v.record(v.string(), v.unknown()), {})
    })
  })
})

type ParsedStory = v.InferOutput<typeof storySchema>

/** The options an arg takes: those its `argTypes` list, or off and on for a boolean. */
function argOptions(story: ParsedStory, arg: string): readonly unknown[] {
  const argType = story.composed.argTypes[arg]
  const options = argType?.options
  if (Array.isArray(options)) return options
  if (typeof story.composed.args[arg] === 'boolean') return [false, true]
  throw new Error(`${story.composed.name}: arg ${arg} lists no options in its argTypes`)
}

/** An option as a variant property's value: a boolean as On or Off, a word capitalized. */
const optionValue = (option: unknown): string =>
  typeof option === 'boolean' ? (option ? 'On' : 'Off') : capitalize(String(option))

function storyRows(story: ParsedStory, variants: Record<string, string>): KitRow[] {
  const args = Object.keys(variants)
  if (args.length === 0) return [{ label: 'Default', properties: { Type: 'Default' }, args: {} }]
  return cartesianProduct(...args.map((arg) => argOptions(story, arg))).map((combination) => {
    const values = combination.map(optionValue)
    return {
      label: values.join(' · '),
      properties: Object.fromEntries(args.map((arg, index) => [variants[arg], values[index]])),
      args: Object.fromEntries(args.map((arg, index) => [arg, combination[index]]))
    }
  })
}

/** What draws a story: its own render, else its meta's. */
const drawingOf = (story: ParsedStory): StoryDrawing => ({
  name: story.composed.name,
  render: story.input.render ?? story.meta.input.render,
  component: story.meta.input.component
})

/** The last segment of a story title, `Design System/Actions/Button` giving `Button`. */
const titleName = (title: string | undefined) => title?.split('/').at(-1) ?? 'Untitled'

/**
 * The kit's pages from its story modules, a page per module in their order, with a set per story
 * that declares `parameters.openpencil`, described by the meta's component description.
 */
export function storyPages(modules: KitModules): StoryPage[] {
  return Object.entries(modules).map(([module, exports]) => {
    const stories = Object.values(exports).flatMap((value) => {
      const parsed = v.safeParse(storySchema, value)
      return parsed.success ? [parsed.output] : []
    })
    const sets = stories.flatMap((story): StorySet[] => {
      const declared = story.composed.parameters.openpencil
      if (declared === undefined) return []
      const spec = v.parse(kitStorySchema, declared)
      return [
        {
          name: spec.set ?? titleName(story.meta.input.title),
          spec,
          rows: storyRows(story, spec.variants),
          args: story.composed.args,
          drawing: drawingOf(story)
        }
      ]
    })
    if (sets.length === 0) throw new Error(`The stories ${module} declare no set`)
    const docs = v.safeParse(
      v.object({ docs: v.object({ description: v.object({ component: v.string() }) }) }),
      stories[0]?.meta.input.parameters
    )
    return {
      title: titleName(stories[0]?.meta.input.title),
      description: docs.success ? docs.output.docs.description.component : undefined,
      sets
    }
  })
}

/** The columns a set draws: an interaction state each, or one cell without them. */
export const setColumns = (set: StorySet): readonly (KitState | null)[] =>
  set.spec.states ? KIT_STATES : [null]

/** A variant's args: the story's, its row's, and `disabled` in the Disabled state. */
export function variantArgs(
  set: StorySet,
  row: KitRow,
  state: KitState | null
): Record<string, unknown> {
  return { ...set.args, ...row.args, ...(state === 'Disabled' ? { disabled: true } : {}) }
}

/** A variant's marks: what it is, its state and control, and its text properties and instances. */
export function variantMarks(
  marks: KitMarks,
  set: StorySet,
  row: KitRow,
  state: KitState | null
): HostMarks {
  const { spec } = set
  const root = marks.variant(
    { ...row.properties, ...(state ? { State: state } : {}) },
    { state: state ?? undefined, behaviour: spec.behaviour, element: spec.element }
  )
  return {
    root: spec.root,
    // A disabled variant is drawn from its `disabled` arg, which the story renders.
    attributes: omit(root, ['disabled']),
    parts: [
      ...Object.entries(spec.text).map(([name, selector]) => ({
        selector,
        attributes: marks.text(name)
      })),
      ...spec.instances.map(({ selector, of, variant }) => ({
        selector,
        attributes: marks.instance(of, variant)
      }))
    ]
  }
}

/** An instance takes its layers from the variant it is of, so its parts mark nothing of their own. */
export function variantInstanceMarks(marks: KitMarks, set: StorySet, row: KitRow): HostMarks {
  return {
    root: set.spec.root,
    attributes: marks.instance(set.name, {
      ...row.properties,
      ...(set.spec.states ? { State: 'Default' } : {})
    }),
    parts: []
  }
}
