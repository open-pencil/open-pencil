/**
 * A project's host page: the page a dev server serves for the editor to frame, which mounts the
 * project's own modules with the project's own framework. Each framework the project has adds
 * its adapter (`host/vue`, `host/react`), then the page starts answering (`host/start`).
 */
import { joinURL } from 'ufo'
import * as v from 'valibot'

import { projectCodeComponent } from '@open-pencil/scene-graph/code-components'
import { isRecord } from '@open-pencil/std/records'

import { serveComponentHost, type FrameworkAdapter } from '../frame'
import {
  acceptsEditorOrigin,
  HOST_ROOT_ID,
  PROJECT_CHANGED_EVENT,
  PROJECT_HOST_CONFIG_ID,
  PROJECT_RELOADING_EVENT,
  reloadsHostPage
} from '../project'
import {
  projectHostConfigSchema,
  projectModulesSchema,
  type ComponentFramework,
  type ProjectComponent
} from '../schema'

const adapters: Partial<Record<ComponentFramework, FrameworkAdapter>> = {}

/** Lets the page mount components of `framework`. */
export function addProjectAdapter(framework: ComponentFramework, adapter: FrameworkAdapter): void {
  adapters[framework] = adapter
}

/** The page's settings, which its server wrote into it. */
function pageConfig(): v.InferOutput<typeof projectHostConfigSchema> {
  const text = document.getElementById(PROJECT_HOST_CONFIG_ID)?.textContent ?? ''
  const config = v.safeParse(v.pipe(v.string(), v.parseJson(), projectHostConfigSchema), text)
  if (!config.success) throw new Error('The component host page has no settings.')
  return config.output
}

/**
 * The address of a module of this project, named from the project's root, under the server's
 * public `base`, or nothing for one elsewhere: the page imports what its own server serves and
 * nothing another names.
 */
function projectModule(module: string, base: string): string | undefined {
  if (!module.startsWith('/') || module.startsWith('//')) return undefined
  const path = joinURL(base, module)
  if (!URL.canParse(path, location.origin)) return undefined
  const url = new URL(path, location.origin)
  return url.origin === location.origin ? url.href : undefined
}

/** The modules among `modules` that a framework the page mounts with reads as components. */
function offered(modules: readonly string[]): ProjectComponent[] {
  return modules.flatMap((module) => {
    const component = projectCodeComponent(module)
    if (!component || !adapters[component.framework]) return []
    return [{ module, framework: component.framework, filename: component.filename }]
  })
}

/**
 * Starts answering the editors the page's settings name, with the adapters added so far.
 * `modules` are the project's modules the page offers as components, as its server found them,
 * and `setup` the project's setup module: what it exports under a framework's name goes around
 * every component of that framework.
 */
export function startProjectHost(modules: unknown = [], setup: unknown = {}): void {
  const components = offered(v.parse(projectModulesSchema, modules))
  const { editors, base } = pageConfig()
  const root = document.getElementById(HOST_ROOT_ID) ?? document.body
  const served = serveComponentHost({
    root,
    adapters,
    accepts: (origin) => acceptsEditorOrigin(origin, editors),
    setup: isRecord(setup) ? setup : {},
    components: () => components,
    async load(request) {
      const address = request.module === undefined ? undefined : projectModule(request.module, base)
      if (!address) throw new Error('This host mounts modules of its own project only.')
      const loaded: unknown = await import(/* @vite-ignore */ address)
      return { component: v.parse(moduleSchema, loaded).default }
    }
  })
  addEventListener(PROJECT_CHANGED_EVENT, () => served.changed())
  // What a page about to be replaced rendered may mix two bundles of a dependency: the page
  // that replaces it is asked again and answers. A reload that leaves this page changes nothing.
  addEventListener(PROJECT_RELOADING_EVENT, (event) => {
    const payload = event instanceof CustomEvent ? (event.detail as unknown) : undefined
    if (reloadsHostPage(payload, decodeURI(location.pathname), base)) served.stop()
  })
}

const moduleSchema = v.looseObject({ default: v.optional(v.unknown()) })
