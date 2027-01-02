import type { ViteDevServer } from 'vite'

import type { KitModules } from '../kit'

/** Loads modules through Vite, one after another, and returns their exports by name. */
export async function loadModules(
  server: ViteDevServer,
  paths: Record<string, string>
): Promise<KitModules> {
  const modules: Record<string, Record<string, unknown>> = {}
  for (const [name, path] of Object.entries(paths)) {
    modules[name] = await server.ssrLoadModule(path)
  }
  return modules
}
