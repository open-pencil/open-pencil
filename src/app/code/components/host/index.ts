import {
  createComponentHost,
  projectHostURL,
  type ComponentHost,
  type ComponentHostOptions
} from '@open-pencil/code-components'
import type { CodeComponent } from '@open-pencil/scene-graph/code-components'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { hostDocument } from '@/app/code/components/host/document'
import frameScript from '@/app/code/components/host/frame/index.ts?script-file'

type HostOptions = Omit<ComponentHostOptions, 'frame'>

/**
 * Starts the editor's own component host: a sandboxed frame with an opaque origin and no network,
 * which compiles the component files it is sent. A component here imports nothing but its
 * framework; one with dependencies runs in its project's host.
 */
export function createBuiltInHost(
  options: Omit<ComponentHostOptions, 'frame'> = {}
): ComponentHost {
  return createComponentHost({
    ...options,
    frame: { srcdoc: hostDocument(frameScript, document.baseURI) }
  })
}

/**
 * Which host renders `component`, as a name to tell hosts apart by: the project at the dev
 * server the settings name, for a component that is a project's module, or the editor's own.
 */
export function componentHostName(component: Pick<CodeComponent, 'module'>): string {
  return component.module === undefined ? '' : codeComponentsDevServer.value
}

/** Starts the host `componentHostName` names: a project's by its dev server, or the editor's own. */
export function createNamedHost(name: string, options: HostOptions = {}): ComponentHost {
  if (name === '') return createBuiltInHost(options)
  return createComponentHost({ ...options, frame: { url: projectHostURL(name) } })
}
