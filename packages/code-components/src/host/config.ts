import type { ComponentProps } from '../frame'
import { plainData, type KnownProp } from '../frame/adapter'
import { PROP_TYPE_CONSTRUCTORS, type ComponentConfig } from '../schema'

/** The name a project's setup lists a component by: its module, and the name it is exported by. */
export function componentKey(module: string, named?: string): string {
  return named === undefined ? module : `${module}#${named}`
}

/**
 * What a project's `config` says of a component's props, and no more: what it leaves unsaid of
 * a prop stays as the component declares it. A default that is no plain data, such as a
 * function, is rendered with and not listed, since a document cannot keep it; the prop then
 * needs no value, whatever requires it, so none is made up in the default's place, and the
 * default the component declares, which it does not render with, is not listed either.
 */
export function configuredProps(config: ComponentConfig | undefined): KnownProp[] {
  return Object.entries(config?.props ?? {}).map(([name, prop]) => {
    const known: KnownProp = { name }
    if (prop.type !== undefined) known.types = [PROP_TYPE_CONSTRUCTORS[prop.type]]
    if (prop.required !== undefined) known.required = prop.required
    if (prop.default !== undefined) {
      known.default = plainData(prop.default).default
      if (known.default === undefined) known.required = false
    }
    if (prop.options !== undefined) known.options = prop.options
    return known
  })
}

/** What a component renders with for each prop left unset, as a project's `config` says. */
export function configuredDefaults(config: ComponentConfig | undefined): ComponentProps {
  const defaults: ComponentProps = {}
  for (const [name, prop] of Object.entries(config?.props ?? {})) {
    if (prop.default !== undefined) defaults[name] = prop.default
  }
  return defaults
}
