import { claimName } from '#dom-css/export/storybook/names'
import { compact } from 'es-toolkit/array'

import { es, vue } from '@open-pencil/emit'

import type { ComponentModel } from '../model'
import { componentClasses, type ComponentStyling } from '../styling'
import { tailwindVariants, variantsName, type TailwindVariants } from '../tailwind-variants'

const identifier = (name: string) => es.identifier(name)

const NAMED = es.parseModule('const $name = $value')
export const TV_IMPORT = es.parseModule(`import { tv } from 'tailwind-variants'`).body
const UI = es.parseModule('const $ui = $variants()')
const PROPS_UI = es.parseModule('const $ui = computed(() => $variants($props))')

/**
 * The `class` a layer's readable class name stands for, as the component is styled, after the
 * design's own classes on the layer and, for Tailwind Variants, with the caller's merged in.
 */
export type ClassAttribute = (
  className: string,
  own?: string,
  caller?: es.SyntaxNode
) => vue.VueAttribute

/** A component's `tv()` call and the names the script declares it, its props, and its classes by. */
export interface ComponentVariants {
  tv: TailwindVariants
  /** The `tv()` call's constant. */
  name: string
  /** The computed classes of each slot, which the template calls. */
  ui: string
  /** The props, read for the variant props the call takes; null when it takes none. */
  props: string | null
}

/** The component's `tv()` call, named apart from what its script declares; null unless styled so. */
export async function componentVariants(
  component: ComponentModel,
  styling: ComponentStyling,
  taken: Set<string>
): Promise<ComponentVariants | null> {
  if (styling !== 'tailwind-variants') return null
  const tv = await tailwindVariants(component)
  return {
    tv,
    name: claimName(variantsName(component), taken),
    ui: claimName('ui', taken),
    props: tv.props.length > 0 ? claimName('props', taken) : null
  }
}

export function variantsDeclaration(variants: ComponentVariants): es.SyntaxNode[] {
  return es.fill(NAMED, { $name: identifier(variants.name), $value: variants.tv.call }).body
}

/** `ui`: the slots' classes for the props, computed again as they change. */
export function uiDeclaration({ tv, name, ui, props }: ComponentVariants): es.SyntaxNode[] {
  if (!props) return es.fill(UI, { $ui: identifier(ui), $variants: identifier(name) }).body
  const args = es.object(
    tv.props.map((prop) => [prop.name, es.member(identifier(props), prop.name)] as const)
  )
  return es.fill(PROPS_UI, {
    $ui: identifier(ui),
    $variants: identifier(name),
    $props: args
  }).body
}

/**
 * `ui.label()`, given the design's own classes and the caller's, which Tailwind Variants
 * merges after the slot's: `ui.root({ class: [$attrs.class] })`.
 */
function slotCall(ui: string, slot: string, own?: string, caller?: es.SyntaxNode): es.SyntaxNode {
  const classes = [...(own ? [es.string(own)] : []), ...(caller ? [caller] : [])]
  const [only] = classes
  const value = classes.length > 1 ? es.array(classes) : only
  return {
    type: 'CallExpression',
    callee: es.member(identifier(ui), slot),
    arguments: classes.length > 0 ? [es.object([['class', value]])] : [],
    optional: false
  }
}

/** How the template writes a layer's `class`: written out, or called from the `tv()` slots. */
export function classAttributes(
  component: ComponentModel,
  styling: ComponentStyling,
  variants: ComponentVariants | null
): ClassAttribute {
  if (variants)
    return (className, own, caller) => {
      const found = variants.tv.classOf(className)
      if ('slot' in found) return vue.bound('class', slotCall(variants.ui, found.slot, own, caller))
      return vue.attribute('class', compact([own, found.utilities]).join(' '))
    }
  const classOf = componentClasses(component, styling === 'css' ? 'css' : 'tailwind')
  return (className, own) => vue.attribute('class', compact([own, classOf(className)]).join(' '))
}
