import { claimName } from '#dom-css/export/storybook/names'

import { es } from '@open-pencil/emit'

import type { ComponentGeneratorOptions, ComponentModel } from '../model'
import {
  tailwindVariants,
  tvImport,
  variantArgument,
  variantsName,
  type TailwindVariants
} from '../tailwind-variants'

/** A component's `tv()` call and the names its module declares it and its slots' classes by. */
export interface ComponentVariants {
  tv: TailwindVariants
  /** What `tv` is imported as, apart from what the module declares. */
  local: string
  name: string
  ui: string
}

const VARIANTS = es.parseModule('const $name = $call')
const UI = es.parseModule('const $ui = $variants()')
const PROPS_UI = es.parseModule('const $ui = $variants($props)')

/** The component's `tv()` call, named apart from what its module declares; null unless styled so. */
export async function componentVariants(
  component: ComponentModel,
  { styling, themeVariables }: ComponentGeneratorOptions,
  taken: Set<string>
): Promise<ComponentVariants | null> {
  if (styling !== 'tailwind-variants') return null
  return {
    tv: await tailwindVariants(component, { themeVariables }),
    local: claimName('tv', taken),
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
  const { tv, local, name, ui } = variants
  const props = tv.props.map(
    (prop) => [prop.name, variantArgument(prop, es.identifier(prop.name))] as const
  )
  return {
    imports: tvImport(local),
    call: es.fill(VARIANTS, { $name: es.identifier(name), $call: es.call(local, [tv.config]) })
      .body,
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
