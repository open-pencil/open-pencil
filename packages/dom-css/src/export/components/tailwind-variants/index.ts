import { layerClassNames } from '#dom-css/behaviours/states/names'
import {
  stateTailwindUtilities,
  type ElementUtilities,
  type PropCondition
} from '#dom-css/behaviours/states/tailwind'
import { claimName } from '#dom-css/export/storybook/names'
import { compact, sortBy, uniq } from 'es-toolkit/array'
import { camelCase, lowerFirst } from 'es-toolkit/string'

import { es } from '@open-pencil/emit'
import { appendAll } from '@open-pencil/std/arrays'

import type { ComponentModel, VariantProp } from '../model'
import { shaderElements } from '../shaders'
import { SHADER_UTILITIES } from '../styling'
import { emittedProperties, loadLonghands, mergeLikeCascade, type SlotBucket } from './merge'

/** The `tv()` call a component's classes come from, and how its markup reaches them. */
export interface TailwindVariants {
  /** The `{ slots, variants, compoundVariants, defaultVariants }` the `tv()` call takes. */
  config: es.SyntaxNode
  /** The variant props the component passes it, in the order the config lists them. */
  props: VariantProp[]
  /**
   * The slot a readable class name is drawn with, or the plain utilities of a layer no state
   * styles, such as a shader's canvas.
   */
  classOf: (className: string) => { slot: string } | { utilities: string }
}

/** Slot names that read as the layer: `root`, then each layer's name below it. */
function slotNames(component: ComponentModel) {
  const readable = layerClassNames(component.styles)
  const root = readable.get(component.styles.root) ?? ''
  const taken = new Set<string>()
  const slots = new Map<string, string>()
  for (const [, className] of readable) {
    const below = className.startsWith(`${root}__`) ? className.slice(root.length + 2) : ''
    slots.set(className, claimName(below ? camelCase(below) : 'root', taken))
  }
  return { readable, slots }
}

/** Utilities as one class string, or the call's empty-string placeholder for none. */
const classString = (bucket: SlotBucket | undefined) =>
  es.string((bucket?.utilities ?? []).map((utility) => utility.className).join(' '))

/** A value's classes per slot: `{ root: '…', label: '…' }`, holding only slots it changes. */
function slotClasses(bySlot: Map<string, SlotBucket>): es.SyntaxNode {
  return es.object(
    [...bySlot]
      .filter(([, bucket]) => bucket.utilities.length > 0)
      .map(([slot, bucket]) => [slot, classString(bucket)] as const)
  )
}

/** The slot's bucket in `bySlot`, made for `props` on first use. */
function bucketOf(
  bySlot: Map<string, SlotBucket>,
  slot: string,
  props: readonly PropCondition[]
): SlotBucket {
  const found = bySlot.get(slot)
  if (found) return found
  const made: SlotBucket = { props, utilities: [] }
  bySlot.set(slot, made)
  return made
}

/**
 * A variant value as Tailwind Variants types it: its `true` and `false` keys stand for booleans,
 * so their values are written as booleans, and every other as its string.
 */
const variantValue = (value: string) =>
  value === 'true' || value === 'false' ? es.parseExpression(value) : es.string(value)

/**
 * A variant prop's value as the `tv()` call takes it: a prop whose options include `true` or
 * `false` passes those as booleans, as Tailwind Variants types them, and any other option as it is.
 */
export function variantArgument(prop: VariantProp, value: es.SyntaxNode): es.SyntaxNode {
  const flags = prop.options.filter((option) => option === 'true' || option === 'false')
  if (flags.length === 0) return value
  const is = (option: string) =>
    es.fill(es.parseExpression('$value === $option'), { $value: value, $option: es.string(option) })
  // Only `true` and `false`: the comparison is the boolean.
  if (flags.length === prop.options.length && prop.options.includes('true')) return is('true')
  return es.fill(es.parseExpression('$isTrue ? true : $isFalse ? false : $value'), {
    $isTrue: is('true'),
    $isFalse: is('false'),
    $value: value
  })
}

/** A compound variant's key: its props and values in the order the config lists the props. */
const compoundKey = (props: readonly PropCondition[]) =>
  JSON.stringify(props.map(({ name, value }) => [name, value]))

/**
 * The component's classes as a Tailwind Variants call: a slot per layer holding its rest and
 * interaction utilities, and what each variant prop's value changes in `variants`, or in
 * `compoundVariants` where a change needs several props at once. Hover, focus, and the states
 * Reka and Radix set stay Tailwind variants in the slots, since the browser and the library
 * apply them, not the props.
 */
export async function tailwindVariants(
  component: ComponentModel,
  { themeVariables = [] }: { themeVariables?: readonly string[] } = {}
): Promise<TailwindVariants> {
  const byProperty = new Map(component.props.map((prop) => [prop.property, prop]))
  const order = new Map(component.props.map((prop, index) => [prop.property, index]))
  const utilities = stateTailwindUtilities(component.styles, {
    lifted: (condition) => byProperty.has(condition.name),
    themeVariables
  })
  const { readable, slots } = slotNames(component)
  const [longhands, emitted] = await Promise.all([
    loadLonghands(),
    emittedProperties(
      [...utilities.values()].flatMap(({ base, byProps }) =>
        [...base, ...byProps.flatMap((rule) => rule.utilities)].map((utility) => utility.bare)
      ),
      themeVariables
    )
  ])

  const base = new Map<string, SlotBucket>()
  const variants = new Map<string, Map<string, Map<string, SlotBucket>>>()
  const compounds = new Map<string, { props: PropCondition[]; bySlot: Map<string, SlotBucket> }>()
  const place = (slot: string, found: ElementUtilities) => {
    appendAll(bucketOf(base, slot, []).utilities, found.base)
    for (const rule of found.byProps) {
      const props = sortBy(rule.props, [(condition) => order.get(condition.name) ?? 0])
      const [only] = props
      if (props.length === 1) {
        const values = variants.get(only.name) ?? new Map<string, Map<string, SlotBucket>>()
        variants.set(only.name, values)
        const bySlot = values.get(only.value) ?? new Map<string, SlotBucket>()
        values.set(only.value, bySlot)
        appendAll(bucketOf(bySlot, slot, props).utilities, rule.utilities)
        continue
      }
      const key = compoundKey(props)
      const compound = compounds.get(key) ?? { props, bySlot: new Map<string, SlotBucket>() }
      compounds.set(key, compound)
      appendAll(bucketOf(compound.bySlot, slot, props).utilities, rule.utilities)
    }
  }
  for (const [element, className] of readable) {
    const slot = slots.get(className)
    const found = utilities.get(element)
    if (slot && found) place(slot, found)
  }
  // Compounds apply in the order listed, so those testing more props come after, as the more
  // specific rules they are in a stylesheet.
  const compounded = sortBy([...compounds.values()], [({ props }) => props.length])
  // Each slot's classes in the order Tailwind Variants joins them: the rest, then each value's
  // in the order the config lists the props, then the compounds'.
  const ordered = sortBy([...variants], [([property]) => order.get(property) ?? 0])
  for (const slot of slots.values())
    mergeLikeCascade(
      compact([
        base.get(slot),
        ...ordered.flatMap(([, values]) => [...values.values()].map((bySlot) => bySlot.get(slot))),
        ...compounded.map(({ bySlot }) => bySlot.get(slot))
      ]),
      longhands,
      emitted
    )

  // A prop that changes no utility is left out; a prop that does lists every option, so the
  // call takes each value the component's prop does.
  const inCompounds = new Set(
    compounded.flatMap(({ props }) => props.map((condition) => condition.name))
  )
  const used = component.props.filter(
    (prop) => variants.has(prop.property) || inCompounds.has(prop.property)
  )
  const variantEntries = used.map((prop) => {
    const values = variants.get(prop.property)
    const options = uniq([...prop.options, ...(values?.keys() ?? [])])
    return [
      prop.name,
      es.object(
        options.map((option) => {
          const bySlot = values?.get(option)
          return [option, bySlot ? slotClasses(bySlot) : es.object([])] as const
        })
      )
    ] as const
  })
  const nameOf = (property: string) => byProperty.get(property)?.name ?? property
  const compoundEntries = compounded.map(({ props, bySlot }) =>
    es.object([
      ...props.map(({ name, value }) => [nameOf(name), variantValue(value)] as const),
      ['class', slotClasses(bySlot)] as const
    ])
  )
  const config = es.object([
    ['slots', es.object([...slots.values()].map((slot) => [slot, classString(base.get(slot))]))],
    ...(variantEntries.length > 0 ? [['variants', es.object(variantEntries)] as const] : []),
    ...(compoundEntries.length > 0
      ? [['compoundVariants', es.array(compoundEntries)] as const]
      : []),
    ...(used.length > 0
      ? [
          [
            'defaultVariants',
            es.object(used.map((prop) => [prop.name, variantValue(prop.default)] as const))
          ] as const
        ]
      : [])
  ])

  const shaders = new Set(
    shaderElements(component.tree).flatMap(({ shader }) => (shader ? [shader.className] : []))
  )
  return {
    config,
    props: used,
    classOf: (className) => {
      const slot = slots.get(className)
      if (slot) return { slot }
      return { utilities: shaders.has(className) ? SHADER_UTILITIES : className }
    }
  }
}

/**
 * `ui.label()`, given the design's own classes and the caller's under `key`, which Tailwind
 * Variants merges after the slot's, the caller's last. Its props take `class` or `className`,
 * never both, so all of them go under one.
 */
export function slotCall(
  ui: string,
  slot: string,
  key: 'class' | 'className',
  classes: es.SyntaxNode[]
): es.SyntaxNode {
  const [only] = classes
  const value = classes.length > 1 ? es.array(classes) : only
  return {
    type: 'CallExpression',
    callee: es.member(es.identifier(ui), slot),
    arguments: classes.length > 0 ? [es.object([[key, value]])] : [],
    optional: false
  }
}

/** `import { tv } from 'tailwind-variants'`, imported as `local` where the component takes `tv`. */
export function tvImport(local: string): es.SyntaxNode[] {
  return es.fill(
    es.parseModule(
      local === 'tv'
        ? `import { tv } from 'tailwind-variants'`
        : `import { tv as $local } from 'tailwind-variants'`
    ),
    { $local: es.identifier(local) }
  ).body
}

/** The name a component's `tv()` call is declared as: `buttonVariants` for `Button`. */
export const variantsName = (component: ComponentModel) => `${lowerFirst(component.name)}Variants`
