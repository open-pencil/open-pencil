import { join } from 'node:path'

import { normalizePath, type Plugin } from 'vite'

import { es } from '@open-pencil/emit'

import type { InstanceAttributes } from '../kit'
import { KIT_MODULES_ID } from '../served/modules'

const PREFIX = '\0kit-instance:'

/**
 * A kit module as its importers are served it: its exports, with each wrapped component in place
 * of its own, marking each use with the instance the kit's `INSTANCES` says it is.
 */
const INSTANCES_MODULE = es.parseModule(`
import * as kit from '$module'
import { INSTANCES } from '$instances'
import { markInstance } from '$marker'
export * from '$module'
`)
const INSTANCE_EXPORT = es.parseModule(
  'export const $component = markInstance(kit.$component, $uses, $attributes)'
)

/**
 * Serves the kit's modules to the modules that import them, such as its examples, with the
 * components `exports` names wrapped to mark their instances; the page, which loads the modules
 * itself to draw their sets, gets them as they are.
 */
export function kitInstancesPlugin(options: {
  /** The kit's modules, by name, as files. */
  modules: Record<string, string>
  /** The components to wrap, by module name. */
  exports: Record<string, string[]>
  /** The module whose `INSTANCES` export maps each use to its instance. */
  instances: string
  attributes: InstanceAttributes
}): Plugin {
  const byPath = new Map(
    Object.entries(options.modules).map(([name, path]) => [normalizePath(path), name])
  )
  return {
    name: 'open-pencil:kit-instances',
    enforce: 'pre',
    async resolveId(id, importer, resolveOptions) {
      // The stories draw the components themselves, as the page does, so they get them as they are.
      if (!importer || importer.startsWith(PREFIX) || importer === KIT_MODULES_ID) return undefined
      const resolved = await this.resolve(id, importer, { ...resolveOptions, skipSelf: true })
      const name = resolved ? byPath.get(normalizePath(resolved.id)) : undefined
      return name && options.exports[name]?.length ? `${PREFIX}${name}` : undefined
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return undefined
      const name = id.slice(PREFIX.length)
      const program = es.fill(INSTANCES_MODULE, {
        $module: es.string(options.modules[name]),
        $instances: es.string(options.instances),
        $marker: es.string(join(import.meta.dir, 'instance.ts'))
      })
      const exports = (options.exports[name] ?? []).flatMap(
        (component) =>
          es.fill(INSTANCE_EXPORT, {
            $component: es.identifier(component),
            $uses: es.member(es.member(es.identifier('INSTANCES'), name), component),
            $attributes: es.json(options.attributes)
          }).body
      )
      return es.printModule({ ...program, body: [...program.body, ...exports] })
    }
  }
}
