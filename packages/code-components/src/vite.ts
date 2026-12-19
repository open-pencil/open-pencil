import { readFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { resolve } from 'node:path'

import { joinURL } from 'ufo'
import * as v from 'valibot'
import type { Plugin, ViteDevServer } from 'vite'

import {
  DEFAULT_EDITOR_ORIGINS,
  HOST_ROOT_ID,
  PROJECT_CHANGED_EVENT,
  PROJECT_HOST_CONFIG_ID,
  PROJECT_HOST_PATH,
  PROJECT_RELOADING_EVENT
} from './project'
import type { ComponentFramework } from './schema'

export interface CodeComponentsOptions {
  /**
   * The frameworks the project's components are written for. Without it, each of Vue and React
   * the project's `package.json` lists among its dependencies.
   */
  frameworks?: ComponentFramework[]
  /**
   * Origins of editors the host page answers, besides the hosted web app, the desktop app, and
   * any page this computer serves to itself: a self-hosted editor's, such as
   * `https://design.example.com`.
   */
  editors?: string[]
  /**
   * Globs of the modules the editor lists as the project's components, from the project's root,
   * each with the component as its default export. Without it, every `.vue` file under `/src`
   * for Vue and every `.jsx` and `.tsx` file there for React.
   */
  components?: string[]
  /**
   * A module of the project, from its root, such as `/src/code-components.ts`, that sets every
   * component up as the project's own app does. Its `vue` export is called with the app each
   * Vue component mounts in, to install plugins such as a store or a router; its `react` export
   * is called with each React component's element and returns it under the app's providers.
   */
  setup?: string
}

/** Where each framework's components are looked for until the project says. */
const COMPONENT_GLOBS: Record<ComponentFramework, string> = {
  vue: '/src/**/*.vue',
  react: '/src/**/*.{jsx,tsx}'
}

/** The packages a project depends on to write components for each framework. */
const FRAMEWORK_PACKAGES: Record<ComponentFramework, readonly string[]> = {
  vue: ['vue'],
  react: ['react', 'react-dom']
}

const dependenciesSchema = v.optional(v.record(v.string(), v.unknown()), {})
const manifestSchema = v.object({
  dependencies: dependenciesSchema,
  devDependencies: dependenciesSchema,
  peerDependencies: dependenciesSchema
})

/**
 * The frameworks the project at `root` lists in its `package.json`. What merely resolves from
 * there says less: another package's own dependency resolves too, and the project writes no
 * components with it.
 */
function listedFrameworks(root: string): ComponentFramework[] {
  let text: string
  try {
    text = readFileSync(resolve(root, 'package.json'), 'utf8')
  } catch {
    return []
  }
  const manifest = v.safeParse(v.pipe(v.string(), v.parseJson(), manifestSchema), text)
  if (!manifest.success) return []
  const { dependencies, devDependencies, peerDependencies } = manifest.output
  const listed = { ...peerDependencies, ...devDependencies, ...dependencies }
  return (['vue', 'react'] as const).filter((framework) =>
    FRAMEWORK_PACKAGES[framework].every((name) => Object.hasOwn(listed, name))
  )
}

/** The host page's own module, which starts it. */
const START_MODULE = 'virtual:open-pencil/code-components-host'
const RESOLVED_START_MODULE = `\0${START_MODULE}`

/**
 * The host page's module: it adds each framework's adapter, starts the host with the modules
 * the globs match, which the dev server lists and keeps current, and tells it of each hot update
 * Vite's client applied and of a reload about to come. It is the page's own module rather than
 * this package's: only a module the dev server transforms has a hot context and its globs, and
 * imports this package's modules at the addresses the server gives them now, which change each
 * time it bundles the project's dependencies again.
 */
function startSource(
  frameworks: readonly ComponentFramework[],
  globs: readonly string[],
  setup: string | undefined
): string {
  // A reload's payload goes with its event: the page stops only for a reload that replaces it.
  const tell = (event: string) =>
    `(detail) => dispatchEvent(new CustomEvent(${JSON.stringify(event)}, { detail }))`
  return [
    ...frameworks.map((name) => `import '@open-pencil/code-components/host/${name}'`),
    `import { startProjectHost } from '@open-pencil/code-components/host/start'`,
    ...(setup === undefined ? [] : [`import * as setup from ${JSON.stringify(setup)}`]),
    `startProjectHost(Object.keys(import.meta.glob(${JSON.stringify(globs)}))${setup === undefined ? '' : ', setup'})`,
    'if (import.meta.hot) {',
    `  import.meta.hot.on('vite:afterUpdate', ${tell(PROJECT_CHANGED_EVENT)})`,
    `  import.meta.hot.on('vite:beforeFullReload', ${tell(PROJECT_RELOADING_EVENT)})`,
    '}',
    ''
  ].join('\n')
}

/** A path from the project's root as the server's dependency scan takes it: without the slash. */
const rooted = (path: string) => path.replace(/^\//, '')

/**
 * The host page: its settings, an element to mount in, and the module that starts it, which the
 * server's HTML transform puts under its public `base`.
 */
function hostPage(editors: readonly string[], base: string): string {
  // JSON in a script element ends at `</script`, which `<` written as an escape never spells.
  const config = JSON.stringify({ editors, base }).replaceAll('<', String.raw`\u003c`)
  return [
    '<!doctype html><html><head><meta charset="utf-8"><title>OpenPencil code components</title></head>',
    `<body style="margin:0"><div id="${HOST_ROOT_ID}"></div>`,
    `<script type="application/json" id="${PROJECT_HOST_CONFIG_ID}">${config}</script>`,
    `<script type="module" src="/@id/__x00__${START_MODULE}"></script>`,
    '</body></html>'
  ].join('')
}

/**
 * Lets OpenPencil put this project's components on its canvas: the dev server serves a page the
 * editor frames, which mounts a component by its module with the project's own framework,
 * styles, and dependencies, and answers with what it rendered. It adds nothing to a build.
 */
export function codeComponents(options: CodeComponentsOptions = {}): Plugin {
  const editors = [...DEFAULT_EDITOR_ORIGINS, ...(options.editors ?? [])]
  let frameworks: readonly ComponentFramework[] = options.frameworks ?? []
  let globs: readonly string[] = options.components ?? []

  /** Answers a request for the host page, or hands what went wrong to the server. */
  async function answer(
    server: ViteDevServer,
    response: ServerResponse,
    next: (error?: unknown) => void
  ): Promise<void> {
    let html: string
    try {
      html = await server.transformIndexHtml(
        PROJECT_HOST_PATH,
        hostPage(editors, server.config.base)
      )
    } catch (error) {
      next(error)
      return
    }
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(html)
  }

  return {
    name: 'open-pencil:code-components',
    apply: 'serve',
    config(config) {
      frameworks = options.frameworks ?? listedFrameworks(resolve(config.root ?? process.cwd()))
      globs = options.components ?? frameworks.map((name) => COMPONENT_GLOBS[name])
      // The components are entries the server looks through for dependencies as it starts, as
      // it does the project's pages: one found only when a component is first mounted has the
      // server bundle again and reload the page under the render.
      const pages = config.optimizeDeps?.entries === undefined ? ['**/*.html'] : []
      return {
        optimizeDeps: {
          entries: [...pages, ...[...globs, ...(options.setup ? [options.setup] : [])].map(rooted)]
        }
      }
    },
    resolveId(id) {
      return id === START_MODULE ? RESOLVED_START_MODULE : undefined
    },
    load(id) {
      return id === RESOLVED_START_MODULE
        ? startSource(frameworks, globs, options.setup)
        : undefined
    },
    configureServer(server) {
      // Under the server's public base, as the editor asks for it: middleware added here runs
      // before Vite's own strips the base from a request.
      server.middlewares.use(
        joinURL(server.config.base, PROJECT_HOST_PATH),
        (request, response, next) => {
          // The page itself, not a file under its path.
          if (request.url !== '/' && request.url !== '') next()
          else void answer(server, response, next)
        }
      )
    }
  }
}
