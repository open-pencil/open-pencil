/**
 * A project's host page: the page a dev server serves for the editor to frame, which mounts the
 * project's own modules with the project's own framework. Each framework the project has adds
 * its adapter (`host/vue`, `host/react`), then the page starts answering (`host/start`).
 */
import { joinURL } from 'ufo'
import * as v from 'valibot'

import { projectCodeComponent } from '@open-pencil/scene-graph/code-components'
import { isRecord } from '@open-pencil/std/records'
import { DEADLINE_MS, SECOND_MS, untilAborted } from '@open-pencil/std/timing'

import { DEFAULT_EXPORT } from '../exports'
import { serveComponentHost, type FrameworkAdapter } from '../frame'
import { knownProps } from '../frame/adapter'
import {
  acceptsEditorOrigin,
  HOST_ROOT_ID,
  PROJECT_CHANGED_EVENT,
  PROJECT_EXPORTS_PATH,
  PROJECT_HOST_CONFIG_ID,
  PROJECT_PROPS_PATH,
  PROJECT_RELOADING_EVENT,
  reloadsHostPage
} from '../project'
import {
  componentsConfigSchema,
  projectExportsSchema,
  projectHostConfigSchema,
  projectModulesSchema,
  projectPropsSchema,
  type ComponentFramework,
  type ComponentProp,
  type ProjectComponent
} from '../schema'
import { componentKey, configuredDefaults, configuredProps } from './config'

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

/**
 * The names each of `modules` may export a component by, as the page's dev server reads them
 * from the modules as they are now.
 */
async function moduleExports(
  modules: readonly string[],
  base: string
): Promise<v.InferOutput<typeof projectExportsSchema>> {
  const response = await fetch(joinURL(base, PROJECT_EXPORTS_PATH), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(modules),
    signal: AbortSignal.timeout(DEADLINE_MS.request)
  })
  if (!response.ok) throw new Error('The dev server did not say what the project exports.')
  return v.parse(v.pipe(v.string(), v.parseJson(), projectExportsSchema), await response.text())
}

/**
 * The props the types of the component `module` exports by `named` declare, as the page's dev
 * server reads them, or nothing when the server does not answer. It is asked as something
 * local is, which answers soon or not at all: a mount goes on without it.
 */
async function typedProps(
  module: string,
  named: string | undefined,
  base: string
): Promise<ComponentProp[] | undefined> {
  try {
    const response = await fetch(joinURL(base, PROJECT_PROPS_PATH), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ module, export: named }),
      signal: AbortSignal.timeout(DEADLINE_MS.probe)
    })
    if (!response.ok) return undefined
    const props = v.safeParse(
      v.pipe(v.string(), v.parseJson(), projectPropsSchema),
      await response.text()
    )
    return props.success ? props.output : undefined
  } catch {
    return undefined
  }
}

/**
 * What a project's setup module says of its components, by the name it lists each by; nothing
 * from one that says it in a way the page does not read, which the console says.
 */
function componentsConfig(setup: unknown): v.InferOutput<typeof componentsConfigSchema> {
  if (!isRecord(setup) || setup.components === undefined) return {}
  const config = v.safeParse(componentsConfigSchema, setup.components)
  if (config.success) return config.output
  console.warn("[code-components] The setup module's `components` is not read:", config.issues)
  return {}
}

/**
 * How long the page reads what the project's modules export before it offers them all as they
 * are named: the list never waits on a module that is slow to load.
 */
const CHECK_MS = 5 * SECOND_MS

/** What the module named `module` holds under `name`. */
async function importedExport(module: string, name: string, base: string): Promise<unknown> {
  const address = projectModule(module, base)
  if (!address) throw new Error('This host mounts modules of its own project only.')
  const loaded: unknown = await import(/* @vite-ignore */ address)
  return isRecord(loaded) && Object.hasOwn(loaded, name) ? loaded[name] : undefined
}

/**
 * Whether what `component` names is something its framework mounts, not a route, a context's
 * value or a table of settings a module also names with a capital. Only the module itself says,
 * so it is imported, as placing the component imports it. One that fails to load or takes past
 * `signal` is offered: placing it says what is wrong.
 */
async function isMountable(
  component: ProjectComponent,
  base: string,
  signal: AbortSignal
): Promise<boolean> {
  try {
    const value = await untilAborted(
      importedExport(component.module, component.export ?? DEFAULT_EXPORT, base),
      signal
    )
    return adapters[component.framework]?.mounts(value) ?? false
  } catch {
    return true
  }
}

/**
 * The components among `modules` that a framework the page mounts with reads: one for each name
 * a module may export a component by.
 */
async function offered(modules: readonly string[], base: string): Promise<ProjectComponent[]> {
  const files = modules.flatMap((module) => {
    const component = projectCodeComponent(module)
    if (!component || !adapters[component.framework]) return []
    return [{ module, framework: component.framework, filename: component.filename }]
  })
  const exported = await moduleExports(
    files.map((file) => file.module),
    base
  )
  const named = files.flatMap((file) =>
    (Object.hasOwn(exported, file.module) ? exported[file.module] : []).map((name) =>
      name === DEFAULT_EXPORT ? file : { ...file, export: name }
    )
  )
  const signal = AbortSignal.timeout(CHECK_MS)
  const mountable = await Promise.all(named.map((each) => isMountable(each, base, signal)))
  return named.filter((_, index) => mountable[index])
}

/**
 * Starts answering the editors the page's settings name, with the adapters added so far.
 * `modules` are the project's modules the page offers as components, as its server found them,
 * and `setup` the project's setup module: what it exports under a framework's name goes around
 * every component of that framework, and its `components` says what the editor lists of each.
 */
export function startProjectHost(modules: unknown = [], setup: unknown = {}): void {
  const offers = v.parse(projectModulesSchema, modules)
  const { editors, base } = pageConfig()
  const root = document.getElementById(HOST_ROOT_ID) ?? document.body
  const configs = componentsConfig(setup)
  // What the server last said of each component's types, for when it does not answer: a list
  // that came back empty then would take the props the editor already shows away.
  const lastTyped = new Map<string, ComponentProp[]>()
  const served = serveComponentHost({
    root,
    adapters,
    accepts: (origin) => acceptsEditorOrigin(origin, editors),
    setup: isRecord(setup) ? setup : {},
    // Asked of the server each time: a module's exports change as its file does.
    components: () => offered(offers, base),
    async load(request) {
      const { module = '', export: named } = request
      const key = componentKey(module, named)
      const config = Object.hasOwn(configs, key) ? configs[key] : undefined
      const [component, read] = await Promise.all([
        importedExport(module, named ?? DEFAULT_EXPORT, base),
        typedProps(module, named, base)
      ])
      if (read) lastTyped.set(key, read)
      const typed = read ?? lastTyped.get(key) ?? []
      return {
        component,
        // What the project lists is said on purpose, over what its types happen to say.
        props: knownProps(typed, configuredProps(config)),
        defaults: configuredDefaults(config)
      }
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
