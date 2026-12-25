import type { ComponentProps } from '../frame'
import { PROP_TYPE_CONSTRUCTORS, type ComponentConfig, type ComponentProp } from '../schema'

/** The name a project's setup lists a component by: its module, and the name it is exported by. */
export function componentKey(module: string, named?: string): string {
  return named === undefined ? module : `${module}#${named}`
}

/** The props a project's `config` lists for a component, as a component declares its own. */
export function configuredProps(config: ComponentConfig | undefined): ComponentProp[] {
  return Object.entries(config?.props ?? {}).map(([name, prop]) => {
    const declared: ComponentProp = {
      name,
      types: prop.type === undefined ? [] : [PROP_TYPE_CONSTRUCTORS[prop.type]],
      required: prop.required ?? false
    }
    if (prop.default !== undefined) declared.default = prop.default
    if (prop.options !== undefined) declared.options = prop.options
    return declared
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
