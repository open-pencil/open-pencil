/**
 * A kit drawn from Storybook stories, in any renderer: each story that declares
 * `parameters.openpencil` is a set, its variants every combination of the options its `argTypes`
 * give the args it names, drawn by the story's own render with the story's args, as Storybook
 * composes them, for CSF 4 stories and plain CSF 3 ones alike. A renderer draws a `StoryDrawing`
 * its own way; everything else is shared.
 */
import type { HostMarks } from '#kits/dom/host'
import type { KitMarks, KitModules, KitState } from '#kits/kit'
import { cartesianProduct } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { capitalize } from 'es-toolkit/string'
import { composeStory, getCsfFactoryAnnotations } from 'storybook/preview-api'
import * as v from 'valibot'

import { kitStorySchema, type KitStory } from './schema'

/** The interaction states a set draws when it asks for them all, in its columns. */
export const KIT_STATES: readonly KitState[] = ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled']

/**
 * One row or column of a set: its label, the variant properties it draws, the args that draw
 * them, and the interaction state a state's column puts the variant in.
 */
export interface KitAxis {
  label: string
  properties: Record<string, string>
  args: Record<string, unknown>
  state?: KitState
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
  rows: KitAxis[]
  /** One per state or column option; a single unlabelled one for a set without either. */
  columns: KitAxis[]
  /** The story's own args, which each variant's args are laid over. */
  args: Record<string, unknown>
  drawing: StoryDrawing
}

export interface StoryPage {
  /** The module the stories are in, by the name the kit gives it. */
  module: string
  title: string
  description?: string
  sets: StorySet[]
}

const argTypeSchema = v.object({
  options: v.optional(v.array(v.unknown())),
  mapping: v.optional(v.record(v.string(), v.unknown())),
  control: v.optional(
    v.union([v.string(), v.object({ labels: v.optional(v.record(v.string(), v.string())) })])
  )
})

/** A composed story, as `composeStory` gives it. */
const composedSchema = v.object({
  storyName: v.string(),
  args: v.record(v.string(), v.unknown()),
  argTypes: v.optional(v.record(v.string(), v.unknown()), {}),
  parameters: v.optional(v.record(v.string(), v.unknown()), {})
})

/** What a story is drawn from: its render, and its meta's title, component, and render. */
const annotationsSchema = v.object({
  story: v.object({ render: v.optional(v.function()) }),
  meta: v.object({
    title: v.optional(v.string()),
    component: v.optional(v.unknown()),
    render: v.optional(v.function())
  })
})

interface ParsedStory {
  composed: v.InferOutput<typeof composedSchema>
  annotations: v.InferOutput<typeof annotationsSchema>
}

/** An option as a variant property's value: its label, On or Off for a boolean, or capitalized. */
function optionValue(option: unknown, labels: Record<string, string> | undefined): string {
  if (typeof option === 'boolean') return option ? 'On' : 'Off'
  const key = String(option)
  return labels?.[key] ?? capitalize(key)
}

/** Each option an arg takes, as a variant property's value and the arg value that draws it. */
function argOptions(story: ParsedStory, arg: string) {
  const parsed = v.safeParse(argTypeSchema, story.composed.argTypes[arg])
  const argType = parsed.success ? parsed.output : {}
  const labels = typeof argType.control === 'object' ? argType.control.labels : undefined
  const options =
    argType.options ?? (typeof story.composed.args[arg] === 'boolean' ? [false, true] : undefined)
  if (!options) {
    throw new Error(`${story.composed.storyName}: arg ${arg} lists no options in its argTypes`)
  }
  const { mapping } = argType
  // An option may stand for another value, as Storybook maps it before the story renders.
  return options.map((option) => ({
    value: optionValue(option, labels),
    arg: mapping && String(option) in mapping ? mapping[String(option)] : option
  }))
}

/** Every combination of the args' options, each a row or a column. */
function axes(story: ParsedStory, args: string[], variants: Record<string, string>): KitAxis[] {
  if (args.length === 0) return [{ label: '', properties: {}, args: {} }]
  const options = args.map((arg) => argOptions(story, arg))
  return cartesianProduct(...options).map((combination) => ({
    label: combination.map((option) => option.value).join(' · '),
    properties: Object.fromEntries(
      args.map((arg, index) => [variants[arg], combination[index].value])
    ),
    args: Object.fromEntries(args.map((arg, index) => [arg, combination[index].arg]))
  }))
}

/** The columns a set draws: the options of its column arg, its states, or one cell. */
function columnsOf(story: ParsedStory, spec: KitStory): KitAxis[] {
  if (spec.columns) return axes(story, [spec.columns], spec.variants)
  const states = spec.states === true ? KIT_STATES : spec.states || []
  if (states.length === 0) return [{ label: '', properties: {}, args: {} }]
  return states.map((state) => ({
    label: state,
    properties: { State: state },
    args: state === 'Disabled' ? { disabled: true } : {},
    state
  }))
}

/** The last segment of a story title, `Design System/Actions/Button` giving `Button`. */
const titleName = (title: string | undefined) => title?.split('/').at(-1) ?? 'Untitled'

/** Each story a module exports, composed with its meta as Storybook composes it. */
function moduleStories(exports: Readonly<Record<string, unknown>>): ParsedStory[] {
  const meta = exports.default
  return Object.entries(exports).flatMap(([name, story]) => {
    if (name === 'default' || name === '__namedExportsOrder') return []
    if ((typeof story !== 'object' && typeof story !== 'function') || story === null) return []
    // CSF 4 stories carry their meta and preview; a CSF 3 story is laid over the module's meta.
    const annotations: unknown = Reflect.apply(getCsfFactoryAnnotations, undefined, [story, meta])
    const parsed = v.safeParse(annotationsSchema, annotations)
    const parts = v.safeParse(
      v.object({ story: v.unknown(), meta: v.unknown(), preview: v.optional(v.unknown()) }),
      annotations
    )
    if (!parsed.success || !parts.success) return []
    const { story: input, meta: metaInput, preview } = parts.output
    // A composed story is the function that renders it, with what it was composed from on it.
    const composedStory: unknown = Reflect.apply(composeStory, undefined, [
      input,
      metaInput,
      preview ?? {},
      undefined,
      name
    ])
    if (typeof composedStory !== 'function') return []
    const fields = ['storyName', 'args', 'argTypes', 'parameters'] as const
    const composed = v.safeParse(
      composedSchema,
      Object.fromEntries(fields.map((field) => [field, Reflect.get(composedStory, field)]))
    )
    return composed.success ? [{ composed: composed.output, annotations: parsed.output }] : []
  })
}

function storySet(story: ParsedStory): StorySet[] {
  const declared = story.composed.parameters.openpencil
  if (declared === undefined) return []
  const spec = v.parse(kitStorySchema, declared)
  const { annotations } = story
  const rowArgs = Object.keys(spec.variants).filter((arg) => arg !== spec.columns)
  return [
    {
      name: spec.set ?? titleName(annotations.meta.title),
      spec,
      rows: axes(story, rowArgs, spec.variants),
      columns: columnsOf(story, spec),
      args: story.composed.args,
      drawing: {
        name: story.composed.storyName,
        render: annotations.story.render ?? annotations.meta.render,
        component: annotations.meta.component
      }
    }
  ]
}

/**
 * The kit's pages from its story modules, a page per module in their order, with a set per story
 * that declares `parameters.openpencil`, described by the meta's component description.
 */
export function storyPages(modules: KitModules): StoryPage[] {
  return Object.entries(modules).flatMap(([module, exports]) => {
    const stories = moduleStories(exports)
    const sets = stories.flatMap(storySet)
    if (sets.length === 0) return []
    const docs = v.safeParse(
      v.object({ docs: v.object({ description: v.object({ component: v.string() }) }) }),
      stories[0]?.composed.parameters
    )
    return [
      {
        module,
        title: titleName(stories[0]?.annotations.meta.title),
        description: docs.success ? docs.output.docs.description.component : undefined,
        sets
      }
    ]
  })
}

/** A variant's properties: its row's, its column's, and the set's own, in the set's order. */
function variantProperties(set: StorySet, row: KitAxis, column: KitAxis): Record<string, string> {
  const properties = { ...row.properties, ...column.properties, ...set.spec.properties }
  // A set of one with no properties of its own is its Type's Default.
  if (Object.keys(properties).length === 0) properties.Type = 'Default'
  const { order } = set.spec
  if (!order) return properties
  return Object.fromEntries(
    [...order, ...Object.keys(properties).filter((name) => !order.includes(name))]
      .filter((name) => name in properties)
      .map((name) => [name, properties[name]])
  )
}

/** A variant's args: the story's, its row's, and its column's. */
export function variantArgs(set: StorySet, row: KitAxis, column: KitAxis): Record<string, unknown> {
  return { ...set.args, ...row.args, ...column.args }
}

/** A variant's marks: what it is, its state and control, and its text properties and instances. */
export function variantMarks(
  marks: KitMarks,
  set: StorySet,
  row: KitAxis,
  column: KitAxis
): HostMarks {
  const { spec } = set
  const root = marks.variant(variantProperties(set, row, column), {
    state: column.state,
    behaviour: spec.behaviour,
    element: spec.element
  })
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

/**
 * An instance of a set's variant at rest, in its first column, which takes its layers from the
 * variant it is of, so its parts mark nothing of their own.
 */
export function variantInstanceMarks(marks: KitMarks, set: StorySet, row: KitAxis): HostMarks {
  return {
    root: set.spec.root,
    attributes: marks.instance(set.name, variantProperties(set, row, set.columns[0])),
    parts: []
  }
}
