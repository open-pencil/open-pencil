/** Loads a Vue kit's page and the kit's modules through Vite, as the app compiles its components, and mounts it. */
import { join } from 'node:path'

import vue from '@vitejs/plugin-vue'
import { createServer, type Plugin } from 'vite'

import { COMPONENT_ATTRIBUTES } from '@open-pencil/dom-css/scene-graph'
import { appSourceConfig } from '@open-pencil/vite-config/app-source'

import { imagesLoading } from '../dom/globals'
import { createKitMarks, type RenderRequest } from '../kit'
import { kitModulesPlugin } from '../served/modules'
import type { mountedMarkup } from './mount'
import { markedRekaPlugin } from './reka'

type MountModule = { mountedMarkup: typeof mountedMarkup }

function isMountModule(module: Record<string, unknown>): module is MountModule {
  return typeof module.mountedMarkup === 'function'
}

/**
 * plugin-vue compiling for the client although Vite loads the modules as a server does: the page
 * mounts in this realm's DOM, which takes a component's `render`, not the `ssrRender` the server
 * build gives it instead.
 */
function clientVue(): Plugin {
  const plugin = vue()
  const forClient = <Hook>(hook: Hook): Hook => {
    if (!hook || typeof hook !== 'object' || !('handler' in hook)) return hook
    const { handler } = hook
    if (typeof handler !== 'function') return hook
    return {
      ...hook,
      handler(this: unknown, first: unknown, second: unknown, options?: object) {
        return Reflect.apply(handler, this, [first, second, { ...options, ssr: false }])
      }
    }
  }
  return { ...plugin, load: forClient(plugin.load), transform: forClient(plugin.transform) }
}

export async function render({ page, sources, about }: RenderRequest): Promise<string> {
  const app = appSourceConfig()
  const server = await createServer({
    root: sources.root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    resolve: { alias: app.alias },
    define: app.define,
    plugins: [markedRekaPlugin(), kitModulesPlugin(sources.modules), clientVue(), ...app.plugins],
    // Reka UI is served through the plugin rather than loaded as a package of its own.
    ssr: { noExternal: ['reka-ui'] },
    // The page loads what it imports on demand; scanning the app for dependencies finds the
    // whole app, through its index.html.
    optimizeDeps: { noDiscovery: true }
  })
  try {
    const modules: Record<string, Record<string, unknown>> = {}
    for (const [name, path] of Object.entries(sources.modules)) {
      modules[name] = await server.ssrLoadModule(path)
    }
    const storyModules: Record<string, Record<string, unknown>> = {}
    for (const [name, path] of Object.entries(sources.stories ?? {})) {
      storyModules[name] = await server.ssrLoadModule(path)
    }
    const drawn = await server.ssrLoadModule(page)
    // The mount loads through Vite too, so it mounts with the Vue the page was compiled against.
    const mount = await server.ssrLoadModule(join(import.meta.dir, 'mount.ts'))
    if (!isMountModule(mount)) throw new Error('The Vue mount has no mountedMarkup')
    const marks = createKitMarks(COMPONENT_ATTRIBUTES)
    return await mount.mountedMarkup(
      drawn.default,
      { marks, modules, about, stories: storyModules },
      {
        instance: COMPONENT_ATTRIBUTES.instance,
        variant: COMPONENT_ATTRIBUTES.variant,
        hidden: COMPONENT_ATTRIBUTES.hidden
      },
      imagesLoading
    )
  } finally {
    await server.close()
  }
}
