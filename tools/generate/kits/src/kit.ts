import type { ComponentType, ReactNode } from 'react'

import type { ReadHTMLMode } from '@open-pencil/core/io/formats/html/import'
import type { Size } from '@open-pencil/scene-graph/primitives'

/** An interaction state a variant is drawn in, as the behaviour's states name them. */
export type KitState = 'Default' | 'Hover' | 'Pressed' | 'Focus' | 'Disabled'

/** How the HTML engine puts an element in each state, as a pointer or the keyboard would. */
const FORCED: Partial<Record<KitState, string>> = {
  Hover: 'hover',
  Pressed: 'active',
  Focus: 'focus-visible'
}

/** The control a set's variants are, bound as the `set_behaviour` tool takes it without kind. */
export interface KitBehaviour {
  values?: Record<string, string | { property: string; on?: string; off?: string }>
  numbers?: Record<string, { min?: number; max?: number; step?: number; default?: number }>
  states?: string
}

/**
 * The id that marks an element as a page of its own: the import names a layer after its
 * element's id, and the runner moves each such layer onto a page of that name.
 */
export const PAGE_PREFIX = 'page:'

/** The id that marks an element as shown in another mode of the kit's variables, likewise. */
export const MODE_PREFIX = 'mode:'

/** What a layer the page marks as the document's thumbnail is named, before the page it goes on. */
export const THUMBNAIL_PREFIX = 'thumbnail:'

/**
 * A variant property's value for a use of a kit component: the value, or the value an attribute
 * of what the use renders maps to once it has mounted, as a radio's `data-state` says whether
 * its group checks it.
 */
export type KitVariantValue = string | { attribute: string; values: Record<string, string> }

/** What one use of a kit component is: an instance of the page's component or set `of`. */
export interface KitInstance {
  of: string
  /** The variant of the set it is, by its properties. */
  variant?: Record<string, KitVariantValue>
}

/**
 * The attribute of a part its control shows and hides, which is drawn hidden in its place while
 * closed, as a browser lays it out once open.
 */
export const REVEALED = 'data-kit-revealed'

/** The attribute a use writes its variant in while it depends on what the use renders. */
export const VARIANT_FROM = 'data-kit-variant-from'

/** The attributes an instance is marked with: what it is an instance of, and which variant. */
export interface InstanceAttributes {
  instance: string
  variant: string
}

/** Whether every value of a variant is fixed, rather than read from what the use renders. */
function isFixed(variant: KitInstance['variant']): variant is Record<string, string> {
  return variant !== undefined && Object.values(variant).every((value) => typeof value === 'string')
}

/**
 * The marks of a use that is `instance`: what it is an instance of, and its variant, or, where an
 * attribute of what it renders decides the variant, what to read once it has mounted.
 */
export function instanceMarks(instance: KitInstance, attributes: InstanceAttributes) {
  const marks: Record<string, string> = { [attributes.instance]: instance.of }
  const { variant } = instance
  if (isFixed(variant)) marks[attributes.variant] = variantName(variant)
  else if (variant) marks[VARIANT_FROM] = JSON.stringify(variant)
  return marks
}

/** For each of the kit's modules, which instance a use of each export is, if any, by its props. */
export type KitInstances = Record<
  string,
  Record<string, (props: Record<string, unknown>) => KitInstance | null>
>

/** A variant's name, as its properties make it: `Size=Small, State=Hover`. */
export function variantName(properties: Readonly<Record<string, string>>): string {
  return Object.entries(properties)
    .map(([property, value]) => `${property}=${value}`)
    .join(', ')
}

/** The size of each cell of a set laid out in rows, in pixels. */
export type KitCell = Size

/** The props a kit component takes to be drawn as one variant of a set. */
export type VariantProps = Record<string, string | boolean>

/** The props of the element that holds a set's variants, side by side. */
export interface SetProps {
  style: Record<string, string>
  [attribute: string]: string | Record<string, string>
}

/**
 * What a kit's page marks its components with, handed to it by the runner so the page imports
 * nothing but the kit: props for the attributes the HTML import reads.
 */
export interface KitMarks {
  /** Props for an element that becomes a page of the document of its own, named `name`. */
  page: (name: string) => { id: string }
  /**
   * Props that make a component an instance of the page's component or set `of`, of `variant`,
   * whose values may be read from an attribute of what it renders once mounted.
   */
  instance: (of: string, variant?: Readonly<Record<string, KitVariantValue>>) => VariantProps
  /** Props for an element whose layer shows the mode `name` of the kit's variables. */
  mode: (name: string) => { id: string }
  /**
   * Props for an element that becomes the document's thumbnail, the picture the gallery and link
   * previews show, placed beside what the page `page` holds.
   */
  thumbnail: (page: string) => { id: string }
  /**
   * Props for the element that holds a component set's variants, named `name`: in rows of
   * `columns` cells of one `cell` size when given, so labels beside them line up, else wrapping.
   * A variant sits in the middle of its cell, or at its top with `align: 'start'`, as an overlay
   * does so the content it opens hangs below it in the cell.
   */
  set: (
    name: string,
    options?: { columns?: number; cell?: KitCell; align?: 'start' | 'center' }
  ) => SetProps
  /**
   * Props that make a component a variant with these properties, in `state` when it is one of
   * them, behaving as the control its Radix root is when `behaviour` binds it. `element` names
   * the Reka UI element it is where its Radix part is drawn as another: a tab trigger with a
   * selected look of its own is a `Tabs.Tab`.
   */
  variant: (
    properties: Readonly<Record<string, string>>,
    options?: { state?: KitState; behaviour?: KitBehaviour; element?: string }
  ) => VariantProps
  /** Props for an element whose text is the component's text property `name`. */
  text: (name: string) => Record<string, string>
  /**
   * Props for a Radix root that renders no element of its own, such as a popover's: its parts
   * mark themselves, while the element around them, which `variant` marks with the behaviour
   * and the root's Reka element, is the control.
   */
  marksParts: () => Record<string, string>
}

/** Where a kit's sources are once installed, as its own CLI or package manager lays them out. */
export interface KitSources {
  /** The installed project, whose packages the kit's modules import. */
  root: string
  /** The kit's stylesheet, compiled with Tailwind for the classes the page uses. */
  stylesheet: string
  /** Each of the kit's modules the page draws with, by name, as files under `root`. */
  modules: Record<string, string>
  /**
   * The Storybook stories the page draws its sets from, by the name of the page each draws, as
   * files: each story that declares `parameters.openpencil` is a set (`stories/schema.ts`). The
   * stories take the kit's modules from `virtual:kit-modules`.
   */
  stories?: Record<string, string>
  /** Import aliases the kit's modules use, such as a project's `@`, as folders. */
  aliases: Record<string, string>
  /**
   * Modules the kit's examples import that its installer leaves out, by name, each as the source
   * of what stands in for it, such as a framework's link rendering as a plain `<a>`.
   */
  standIns: Record<string, string>
  /** What installed them, such as `shadcn@4.23.1`, which the document records. */
  installer: string
  /** What the kit's documentation says about each of its components, by module name. */
  docs: Record<string, KitDoc>
}

/** A component's documentation: its title, what it is in a sentence, and where to read more. */
export interface KitDoc {
  title: string
  description: string
  links: Record<string, string>
}

/**
 * A work a kit is made from, which its document credits wherever it is shown: what it is, who
 * made it, where it lives, and the license it is used under as an SPDX identifier.
 */
export interface KitCredit {
  name: string
  author: string
  url: string
  license: string
}

/**
 * What the page is told about the kit beside its modules: what installed it, its docs, the license
 * the document is shared under and the works it credits, and the custom properties its theme
 * declares on the root, with the colors among them.
 */
export type KitAbout = Pick<KitSources, 'installer' | 'docs'> &
  Pick<KitDefinition, 'license' | 'credits'> & { theme: KitTheme }

/** The custom properties a kit's theme declares on its root, by what they hold. */
export interface KitTheme {
  /** The ones that hold a color, which the page can show as swatches. */
  colors: string[]
}

/** The kit's modules as the page receives them: each module's exports, by module name. */
export type KitModules = Readonly<Record<string, Readonly<Record<string, unknown>>>>

/** What the worker is asked to render: the page module, the kit's sources, and what it is. */
export interface RenderRequest {
  page: string
  sources: KitSources
  about: KitAbout
  /** The module of the kit's `INSTANCES`, when its uses of components are to be instances. */
  instances?: string
}

/** What the worker posts back: the page's markup, or why it could not render it. */
export type RenderReply = { html: string } | { error: string }

/** What draws a kit's page: React, or Vue compiled as the app compiles it. */
export type KitRenderer = 'react' | 'vue'

/** A UI kit the runner draws: its components rendered to a page, styled, and imported. */
export interface KitDefinition {
  /** The document's name. */
  name: string
  /** The license the document is shared under, as an SPDX identifier. */
  license: string
  /** The works the kit is made from, which the document credits, in the order it lists them. */
  credits: readonly KitCredit[]
  /**
   * The module whose default export draws the page: `(marks, modules, about, stories) =>
   * element` in React, or a component taking them as props in Vue.
   */
  page: string
  /** What the page and the kit's modules are written in; React when not given. */
  renderer?: KitRenderer

  /** The ways the page is styled, each a mode of the kit's variables, as its themes switch. */
  modes: readonly ReadHTMLMode[]
  /** Installs the kit's sources, or finds them installed. */
  sources: () => Promise<KitSources>
  /** CSS for the page around the kit's components, after the kit's own stylesheet. */
  css?: string
  /**
   * The color variable the document's pages take as their background, by name, as the kit's own
   * canvas or background color; the editor's default without one.
   */
  pageBackground?: string
  /**
   * The module whose `INSTANCES` export says, for the kit's components, which of the page's
   * components or variants each use of one is, so the kit's own examples become instances.
   */
  instances?: string
}

export function createKitMarks(attributes: {
  set: string
  component: string
  reka: string
  behaviour: string
  instance: string
  variant: string
  text: string
}): KitMarks {
  return {
    text: (name) => ({ [attributes.text]: name }),
    marksParts: () => ({ [attributes.behaviour]: '{}' }),
    instance: (of, variant) =>
      instanceMarks({ of, variant: variant && { ...variant } }, attributes),
    page: (name) => ({ id: `${PAGE_PREFIX}${name}` }),
    mode: (name) => ({ id: `${MODE_PREFIX}${name}` }),
    thumbnail: (page) => ({ id: `${THUMBNAIL_PREFIX}${page}` }),
    set: (name, { columns, cell, align = 'center' } = {}): SetProps => ({
      [attributes.set]: name,
      style:
        columns && cell
          ? {
              display: 'grid',
              gridTemplateColumns: `repeat(${columns}, ${cell.width}px)`,
              gridAutoRows: `${cell.height}px`,
              alignItems: align,
              // Each variant keeps its own size in its cell, as an app draws it.
              justifyItems: 'start'
            }
          : {
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              gap: '16px',
              padding: '16px'
            }
    }),
    variant(properties, { state, behaviour, element } = {}) {
      const props: VariantProps = { [attributes.component]: variantName(properties) }
      if (element) props[attributes.reka] = element
      const forced = state && FORCED[state]
      if (forced) props['data-force-state'] = forced
      if (state === 'Disabled') props.disabled = true
      if (behaviour) props[attributes.behaviour] = JSON.stringify(behaviour)
      return props
    }
  }
}

/** The props the page gives a kit component: its children, classes, and anything it takes. */
export interface KitComponentProps {
  children?: ReactNode
  className?: string
  [prop: string]: unknown
}

/** A component the page draws with: the export `name` of the kit's module `module`. */
export function kitComponent(
  modules: KitModules,
  module: string,
  name: string
): ComponentType<KitComponentProps> {
  const component = modules[module]?.[name]
  // React components are functions, or objects such as `forwardRef` and `memo` return.
  if (typeof component !== 'function' && (typeof component !== 'object' || component === null))
    throw new Error(`The kit's ${module} has no component ${name}`)
  return component as ComponentType<KitComponentProps>
}
