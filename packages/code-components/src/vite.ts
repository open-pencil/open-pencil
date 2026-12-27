import { readFileSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve, sep } from 'node:path'

import { chunk } from 'es-toolkit'
import { joinURL } from 'ufo'
import * as v from 'valibot'
import { parseAst, type Plugin, type ViteDevServer } from 'vite'

import { createPropsReader } from './docgen'
import { DEFAULT_EXPORT, exportedNames, namesComponent } from './exports'
import {
  DEFAULT_EDITOR_ORIGINS,
  HOST_ROOT_ID,
  PROJECT_CHANGED_EVENT,
  PROJECT_EXPORTS_PATH,
  PROJECT_HOST_CONFIG_ID,
  PROJECT_HOST_PATH,
  PROJECT_PROPS_PATH,
  PROJECT_RELOADING_EVENT
} from './project'
import { projectModulesSchema, projectPropsRequestSchema, type ComponentFramework } from './schema'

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
   * Globs of the modules the editor lists the components of, from the project's root; one that
   * starts with `!` leaves out what it matches. A module's components are its default export
   * and each export whose name starts with a capital. Without it, every `.vue` file under `/src`
   * for Vue and every `.jsx` and `.tsx` file there for React, but for tests and stories.
   */
  components?: string[]
  /**
   * A module of the project, from its root, such as `/src/code-components.ts`, that sets every
   * component up as the project's own app does. Its `vue` export is called with the app each
   * Vue component mounts in, to install plugins such as a store or a router; its `react` export
   * is called with each React component's element and returns it under the app's providers;
   * its `components` export says which props the editor lists for a component.
   */
  setup?: string
  /**
   * The config file, from the project's root, whose compiler options the types of React
   * components are read with, for the props they declare. Without it `tsconfig.app.json`, else
   * `tsconfig.json`.
   */
  tsconfig?: string
}

/** Where each framework's components are looked for until the project says. */
const COMPONENT_GLOBS: Record<ComponentFramework, string> = {
  vue: '/src/**/*.vue',
  react: '/src/**/*.{jsx,tsx}'
}

/** The files beside components that mount none: their tests and their stories. */
const NOT_COMPONENTS = '!/src/**/*.{test,spec,stories}.*'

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

/** The exports request's path under the host page's. */
const EXPORTS_ROUTE = PROJECT_EXPORTS_PATH.slice(PROJECT_HOST_PATH.length)

/** The props request's path under the host page's. */
const PROPS_ROUTE = PROJECT_PROPS_PATH.slice(PROJECT_HOST_PATH.length)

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

/** A glob from the project's root as the server's dependency scan takes it: without the slash. */
const rooted = (glob: string) => glob.replace(/^(!?)\//, '$1')

/** How many modules the server reads the exports of at a time. */
const EXPORTS_AT_A_TIME = 16

/** The longest list of modules the server reads from a request, in bytes. */
const MAX_EXPORTS_REQUEST_BYTES = 1024 * 1024

/** A request's body as text, or nothing for one longer than the server reads. */
async function requestText(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const part of request) {
    const bytes = Buffer.from(part as Uint8Array)
    size += bytes.byteLength
    if (size > MAX_EXPORTS_REQUEST_BYTES) return undefined
    chunks.push(bytes)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** The names `code` may export components by; none from code that does not parse. */
function componentNames(code: string): string[] {
  try {
    return exportedNames(parseAst(code)).filter(namesComponent)
  } catch {
    return []
  }
}

/** Whether `module` names a file under the project at `root`, and nothing else of the server's. */
const ofProject = (root: string, module: string) =>
  module.startsWith('/') &&
  !/[?#\0]/.test(module) &&
  resolve(root, module.slice(1)).startsWith(root + sep)

/** A file whose change may change what a component's types say: they can name what a JSON file holds. */
const TYPED_SOURCE = /\.(?:[cm]?[jt]sx?|json)$/

/** Whether `file` is, links followed, a file under `root` and not one a link there leads out to. */
async function insideProject(root: string, file: string): Promise<boolean> {
  try {
    const [project, actual] = await Promise.all([realpath(root), realpath(file)])
    return actual.startsWith(project + sep)
  } catch {
    return false
  }
}

/**
 * Reads which names the project's modules may export components by, from each module as the
 * server transforms it, which is JavaScript whatever it was written in. A module is read again
 * only once the server has transformed it again.
 */
function createExportsReader(server: ViteDevServer) {
  const read = new Map<string, { etag: string | undefined; names: string[] }>()
  const root = resolve(server.config.root)

  async function namesOf(module: string): Promise<string[]> {
    if (!ofProject(root, module)) return []
    // A module that does not compile now offers nothing until it does.
    const transformed = await server.transformRequest(module).catch(() => null)
    if (!transformed) return []
    const known = read.get(module)
    if (known?.etag !== undefined && known.etag === transformed.etag) return known.names
    // A development plugin may export names of its own from a module, as one that keeps a
    // router's files refreshing does: a component is one the module's file itself names.
    const source = await readFile(resolve(root, module.slice(1)), 'utf8').catch(() => '')
    const names = componentNames(transformed.code).filter(
      (name) => name === DEFAULT_EXPORT || source.includes(name)
    )
    read.set(module, { etag: transformed.etag, names })
    return names
  }

  return async (modules: readonly string[]): Promise<Record<string, string[]>> => {
    const exported: Record<string, string[]> = {}
    for (const some of chunk([...modules], EXPORTS_AT_A_TIME)) {
      const names = await Promise.all(some.map(namesOf))
      for (const [index, module] of some.entries()) exported[module] = names[index]
    }
    return exported
  }
}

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
      globs = options.components ?? [
        ...frameworks.map((name) => COMPONENT_GLOBS[name]),
        NOT_COMPONENTS
      ]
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
      const exportsOf = createExportsReader(server)
      const root = resolve(server.config.root)
      const propsOf = createPropsReader(root, options.tsconfig)
      // What a component's types say changes with any file they are written across, and with
      // no other: reading them again is work the server does between its own requests.
      server.watcher.on('all', (_event, path) => {
        if (TYPED_SOURCE.test(path)) propsOf.changed()
      })
      /**
       * Answers a request of the host page's own with what `work` makes of its body, read as
       * `schema` says.
       */
      async function answerPage<TSchema extends v.GenericSchema>(
        request: IncomingMessage,
        response: ServerResponse,
        next: (error?: unknown) => void,
        schema: TSchema,
        work: (asked: v.InferOutput<TSchema>) => Promise<unknown>
      ): Promise<void> {
        // Only the page this server serves asks: another site's page is told nothing of the project.
        if (request.method !== 'POST' || request.headers['sec-fetch-site'] !== 'same-origin') {
          response.statusCode = 403
          response.end()
          return
        }
        // A request that ends before its body is read rejects, as a page closed meanwhile does.
        try {
          const asked = v.safeParse(
            v.pipe(v.string(), v.parseJson(), schema),
            (await requestText(request)) ?? ''
          )
          if (!asked.success) {
            response.statusCode = 400
            response.end()
            return
          }
          const answered = await work(asked.output)
          response.setHeader('Content-Type', 'application/json')
          response.end(JSON.stringify(answered))
        } catch (error) {
          next(error)
        }
      }
      /**
       * The props the types of a component of the project declare. Only a component is read:
       * an export the server itself finds in the module as it serves it, in a file of the
       * project's own. Any other file's types are not this page's to ask for.
       */
      async function typedProps(asked: v.InferOutput<typeof projectPropsRequestSchema>) {
        const { module, export: named = DEFAULT_EXPORT } = asked
        const exported = await exportsOf([module])
        if (!exported[module].includes(named)) return []
        const file = resolve(root, module.slice(1))
        return (await insideProject(root, file)) ? propsOf.props(file, asked.export) : []
      }
      // Under the server's public base, as the editor asks for it: middleware added here runs
      // before Vite's own strips the base from a request.
      server.middlewares.use(
        joinURL(server.config.base, PROJECT_HOST_PATH),
        (request, response, next) => {
          if (request.url === EXPORTS_ROUTE) {
            void answerPage(request, response, next, projectModulesSchema, exportsOf)
          } else if (request.url === PROPS_ROUTE) {
            void answerPage(request, response, next, projectPropsRequestSchema, typedProps)
          }
          // The page itself, not a file under its path.
          else if (request.url !== '/' && request.url !== '') next()
          else void answer(server, response, next)
        }
      )
    }
  }
}
