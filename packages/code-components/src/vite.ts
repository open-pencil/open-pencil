import type { ServerResponse } from 'node:http'

import type { Plugin, ViteDevServer } from 'vite'

import {
  DEFAULT_EDITOR_ORIGINS,
  HOST_ROOT_ID,
  PROJECT_CHANGED_EVENT,
  PROJECT_HOST_CONFIG_ID,
  PROJECT_HOST_PATH
} from './project'
import type { ComponentFramework } from './schema'

export interface CodeComponentsOptions {
  /**
   * The frameworks the project's components are written for. Without it, each of Vue and React
   * the project has installed.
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
}

/** Where each framework's components are looked for until the project says. */
const COMPONENT_GLOBS: Record<ComponentFramework, string> = {
  vue: '/src/**/*.vue',
  react: '/src/**/*.{jsx,tsx}'
}

const FRAMEWORKS: readonly ComponentFramework[] = ['vue', 'react']

/** The host page's own module, which starts it. */
const START_MODULE = 'virtual:open-pencil/code-components-host'
const RESOLVED_START_MODULE = `\0${START_MODULE}`

/**
 * The host page's module: it starts the host with the modules the globs match, which the dev
 * server lists and keeps current, and tells it of each hot update Vite's client applied. It is
 * the page's own module rather than this package's, since only a module the dev server
 * transforms has a hot context and its globs.
 */
function startSource(globs: readonly string[]): string {
  return `import { startProjectHost } from '@open-pencil/code-components/host/start'
startProjectHost(Object.keys(import.meta.glob(${JSON.stringify(globs)})))
if (import.meta.hot) {
  import.meta.hot.on('vite:afterUpdate', () => dispatchEvent(new Event(${JSON.stringify(PROJECT_CHANGED_EVENT)})))
}
`
}

/** A module of this package as a page of the dev server loads it. */
const hostScript = (entry: string) =>
  `<script type="module" src="/@id/@open-pencil/code-components/host/${entry}"></script>`

/** The host page: its settings, an element to mount in, and each framework's adapter. */
function hostPage(frameworks: readonly ComponentFramework[], editors: readonly string[]): string {
  // JSON in a script element ends at `</script`, which `<` written as an escape never spells.
  const config = JSON.stringify({ editors }).replaceAll('<', String.raw`<`)
  return [
    '<!doctype html><html><head><meta charset="utf-8"><title>OpenPencil code components</title></head>',
    `<body style="margin:0"><div id="${HOST_ROOT_ID}"></div>`,
    `<script type="application/json" id="${PROJECT_HOST_CONFIG_ID}">${config}</script>`,
    ...frameworks.map(hostScript),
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

  /** The frameworks the project resolves, as its own modules would import them. */
  async function installedFrameworks(server: ViteDevServer): Promise<ComponentFramework[]> {
    const resolved = await Promise.all(
      FRAMEWORKS.map((framework) => server.pluginContainer.resolveId(framework))
    )
    return FRAMEWORKS.filter((_, index) => resolved[index] !== null)
  }

  /** The frameworks the page mounts with, found once: a project's do not change while it runs. */
  let found: Promise<ComponentFramework[]> | undefined
  const frameworksOf = (server: ViteDevServer): Promise<ComponentFramework[]> =>
    (found ??= options.frameworks
      ? Promise.resolve(options.frameworks)
      : installedFrameworks(server))
  let devServer: ViteDevServer | undefined

  async function page(server: ViteDevServer): Promise<string> {
    const frameworks = await frameworksOf(server)
    return server.transformIndexHtml(PROJECT_HOST_PATH, hostPage(frameworks, editors))
  }

  /** Answers a request for the host page, or hands what went wrong to the server. */
  async function answer(
    server: ViteDevServer,
    response: ServerResponse,
    next: (error?: unknown) => void
  ): Promise<void> {
    let html: string
    try {
      html = await page(server)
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
    resolveId(id) {
      return id === START_MODULE ? RESOLVED_START_MODULE : undefined
    },
    async load(id) {
      if (id !== RESOLVED_START_MODULE || !devServer) return undefined
      const frameworks = await frameworksOf(devServer)
      return startSource(options.components ?? frameworks.map((name) => COMPONENT_GLOBS[name]))
    },
    configureServer(server) {
      devServer = server
      server.middlewares.use(PROJECT_HOST_PATH, (request, response, next) => {
        // The page itself, not a file under its path.
        if (request.url !== '/' && request.url !== '') next()
        else void answer(server, response, next)
      })
    }
  }
}
