import { claimName } from '#dom-css/export/storybook/names'

import { es } from '@open-pencil/emit'

import type { ComponentModel } from '../model'
import type { ComponentStyling } from '../styling'
import { tailwindVariants, variantsName, type TailwindVariants } from '../tailwind-variants'
import type { OwnClasses } from './shared'

/** A component's `tv()` call and the names its module declares it and its slots' classes by. */
export interface ComponentVariants {
  tv: TailwindVariants
  name: string
  ui: string
}

/** `ui.label()`, given the design's own classes and the caller's, which Tailwind Variants merges. */
export function slotCall(
  ui: string,
  slot: string,
  { own, caller }: OwnClasses = {}
): es.SyntaxNode {
  const entries = [
    ...(own ? [['class', es.string(own)] as const] : []),
    ...(caller ? [['className', caller] as const] : [])
  ]
  return {
    type: 'CallExpression',
    callee: es.member(es.identifier(ui), slot),
    arguments: entries.length > 0 ? [es.object(entries)] : [],
    optional: false
  }
}

const TV_IMPORT = es.parseModule(`import { tv } from 'tailwind-variants'`).body
const VARIANTS = es.parseModule('const $name = $call')
const UI = es.parseModule('const $ui = $variants()')
const PROPS_UI = es.parseModule('const $ui = $variants($props)')

/** The component's `tv()` call, named apart from what its module declares; null unless styled so. */
export async function componentVariants(
  component: ComponentModel,
  styling: ComponentStyling,
  taken: Set<string>
): Promise<ComponentVariants | null> {
  if (styling !== 'tailwind-variants') return null
  return {
    tv: await tailwindVariants(component),
    name: claimName(variantsName(component), taken),
    ui: claimName('ui', taken)
  }
}

/**
 * What the module adds for its `tv()` call: the import, the call beside the component, and `ui`,
 * the slots' classes for its props, in the component. Nothing when it has none.
 */
export function variantsDeclarations(variants: ComponentVariants | null) {
  if (!variants) return { imports: [], call: [], ui: [] }
  const { tv, name, ui } = variants
  const props = tv.props.map((prop) => [prop.name, es.identifier(prop.name)] as const)
  return {
    imports: TV_IMPORT,
    call: es.fill(VARIANTS, { $name: es.identifier(name), $call: tv.call }).body,
    ui:
      props.length > 0
        ? es.fill(PROPS_UI, {
            $ui: es.identifier(ui),
            $variants: es.identifier(name),
            $props: es.object(props)
          }).body
        : es.fill(UI, { $ui: es.identifier(ui), $variants: es.identifier(name) }).body
  }
}
