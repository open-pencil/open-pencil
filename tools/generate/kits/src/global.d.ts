/** The kit's modules, by name, as a kit's stories import them (`served/modules.ts`). */
declare module 'virtual:kit-modules' {
  import type { KitModules } from './kit'

  export const modules: KitModules
}
