import {
  createComponentHost,
  projectHostURL,
  type ComponentHost,
  type ComponentHostOptions
} from '@open-pencil/code-components'
import { codeComponentKey, type CodeComponent } from '@open-pencil/scene-graph/code-components'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { hostDocument } from '@/app/code/components/host/document'
import frameScript from '@/app/code/components/host/frame/index.ts?script-file'

type HostOptions = Omit<ComponentHostOptions, 'frame'>

/**
 * Starts the editor's own component host: a sandboxed frame with an opaque origin and no network,
 * which compiles the component files it is sent. A component here imports nothing but its
 * framework; one with dependencies runs in its project's host.
 */
export function createBuiltInHost(options: HostOptions = {}): ComponentHost {
  return createComponentHost({
    ...options,
    frame: { srcdoc: hostDocument(frameScript, document.baseURI) }
  })
}

/** What names the editor's own host for one component file, before the file's key. */
const FILE_HOST_PREFIX = 'file:'

/**
 * Which host renders `component`, as a name to tell hosts apart by: the project at the dev
 * server the settings name, for a component that is a project's module, or the editor's own for
 * the component's file. Each file has a host to itself, on the canvas and shown live alike, so
 * what one file's code does in its frame never meets another file's source or props.
 */
export function componentHostName(
  component: Pick<CodeComponent, 'module' | 'framework' | 'filename' | 'source'>
): string {
  if (component.module !== undefined) return codeComponentsDevServer.value
  return `${FILE_HOST_PREFIX}${codeComponentKey({ ...component, props: {} })}`
}

/** The name of the host of the project at the dev server the settings name. */
export function projectHostName(): string {
  return codeComponentsDevServer.value
}

/** Whether `name` is the editor's own host for one component file, not a project's. */
export function isFileHost(name: string): boolean {
  return name.startsWith(FILE_HOST_PREFIX)
}

/** Starts the host `componentHostName` names: a project's by its dev server, or the editor's own. */
export function createNamedHost(name: string, options: HostOptions = {}): ComponentHost {
  if (isFileHost(name)) return createBuiltInHost(options)
  return createComponentHost({ ...options, frame: { url: projectHostURL(name) } })
}
