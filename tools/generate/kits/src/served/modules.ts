import type { Plugin } from 'vite'

import { es } from '@open-pencil/emit'

/** The module a kit's stories import its modules from. */
export const KIT_MODULES = 'virtual:kit-modules'
/** The id the kit's modules are served under, which the modules it imports see as their importer. */
export const KIT_MODULES_ID = `\0${KIT_MODULES}`

const MODULE_IMPORT = es.parseModule("import * as $name from '$path'")
const MODULES_EXPORT = es.parseModule('export const modules = $modules')

/**
 * Serves `virtual:kit-modules`: each of the kit's modules, by name, as its exports. A kit's
 * stories draw with the modules its installer laid out wherever it laid them, which no import
 * path in the stories could name.
 */
export function kitModulesPlugin(modules: Record<string, string>): Plugin {
  return {
    name: 'open-pencil:kit-modules',
    resolveId: (id) => (id === KIT_MODULES ? KIT_MODULES_ID : undefined),
    load(id) {
      if (id !== KIT_MODULES_ID) return undefined
      const entries = Object.entries(modules)
      const imports = entries.flatMap(
        ([, path], index) =>
          es.fill(MODULE_IMPORT, { $name: es.identifier(`module${index}`), $path: es.string(path) })
            .body
      )
      const exported = es.fill(MODULES_EXPORT, {
        $modules: es.object(entries.map(([name], index) => [name, es.identifier(`module${index}`)]))
      })
      return es.printModule({ ...exported, body: [...imports, ...exported.body] })
    }
  }
}
