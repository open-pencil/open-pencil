import { omit } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'
import {
  createCodeInstance,
  type CodeComponentRender,
  installCodeComponentRenderer,
  renderCodeComponent,
  setCodeInstanceLayers,
  staleCodeInstances,
  withCodeInstanceProps
} from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import {
  codeComponentFramework,
  readCodeComponent,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { createMutex } from '@open-pencil/std/async'
import { errorMessage } from '@open-pencil/std/errors'

import type { ComponentHost } from '@/app/code/components/host'
import { componentLayers } from '@/app/code/components/host/layers'

export function isCodeComponentFile(fileName: string): boolean {
  return codeComponentFramework(fileName) !== undefined
}

/** The session's component host, started with the first component rendered. */
let host: ComponentHost | undefined

/** The host and the compilers it carries, loaded with the first component rendered. */
async function componentHost(): Promise<ComponentHost> {
  if (host) return host
  const { createComponentHost } = await import('@/app/code/components/host')
  host ??= createComponentHost()
  return host
}

/** The layers of what `component` renders with its props, in the session's host. */
async function hostRender(component: CodeComponent): Promise<CodeComponentRender> {
  const host = await componentHost()
  const mount = await host.mount(component, component.props)
  try {
    const layers = await componentLayers(mount.rendered.snapshot, component.filename)
    return { layers, props: mount.rendered.props }
  } finally {
    await mount.unmount()
  }
}

/**
 * Makes the app's component host what draws code components, for the editor and for anything
 * that renders them through Core, such as design JSX an agent writes. The host itself starts
 * with the first component rendered.
 */
export function installComponentHost(): void {
  installCodeComponentRenderer(hostRender)
}

/** The layers of what `component` renders with its props. */
async function renderedLayers(component: CodeComponent): Promise<CodeComponentRender> {
  const layers = await renderCodeComponent(component)
  if (!layers) throw new Error('Nothing here renders components')
  return layers
}

/**
 * Places a component file on the current page as a code instance, its top-left corner at
 * `point`, drawn as it renders without props; the instance's id.
 */
export async function placeCodeComponent(
  editor: Editor,
  file: { name: string; source: string },
  point: Vector
): Promise<string> {
  const framework = codeComponentFramework(file.name)
  if (!framework) throw new Error(`${file.name} is not a Vue or React component file`)
  const component: CodeComponent = {
    framework,
    filename: file.name,
    source: file.source,
    props: {}
  }
  // Rendered before the edit, so edits made meanwhile stay out of its undo step.
  const layers = await renderedLayers(component)
  const pageId = editor.state.currentPageId
  const id = editor.recordEdit({ label: 'Place component', selection: 'restore' }, () => {
    const instance = createCodeInstance(editor.graph, pageId, component, point)
    setCodeInstanceLayers(editor.graph, instance.id, layers)
    computeAllLayouts(editor.graph, pageId)
    editor.select([instance.id])
    return instance.id
  })
  editor.requestRender()
  return id
}

/** Prop changes take turns, so a slow render never lands over a later one. */
const propChanges = createMutex()

/**
 * Renders a code instance again with the props `change` makes of those it has once its turn
 * comes, and replaces its sublayers, as one undo step.
 */
async function changeCodeInstanceProps(
  editor: Editor,
  id: string,
  change: (props: CodeComponent['props']) => CodeComponent['props']
): Promise<void> {
  await propChanges.run(async () => {
    const before = editor.graph.getNode(id)
    const component = before && readCodeComponent(before)
    if (!component) throw new Error('The layer is not a code instance')
    const props = change(component.props)
    const render = await renderedLayers({ ...component, props })
    editor.recordEdit({ label: 'Change component props', selection: 'keep', ownStep: true }, () => {
      const instance = editor.graph.getNode(id)
      // Deleted while its component rendered.
      if (!instance) return
      editor.graph.updateNode(id, { pluginData: withCodeInstanceProps(instance, props) })
      setCodeInstanceLayers(editor.graph, id, render)
      const pageId = editor.graph.pageOf(id)
      if (pageId) computeAllLayouts(editor.graph, pageId)
    })
    editor.requestRender()
  })
}

/** Renders a code instance again with `props` in place of those it has. */
export function setCodeInstanceProps(
  editor: Editor,
  id: string,
  props: CodeComponent['props']
): Promise<void> {
  return changeCodeInstanceProps(editor, id, () => props)
}

/**
 * Sets one prop of a code instance and renders it again; `undefined` takes the prop off, which
 * leaves the component its default.
 */
export function setCodeInstanceProp(
  editor: Editor,
  id: string,
  name: string,
  value: unknown
): Promise<void> {
  return changeCodeInstanceProps(editor, id, (props) =>
    value === undefined ? omit(props, [name]) : { ...props, [name]: value }
  )
}

/**
 * Draws again every code instance of the document whose sublayers are not drawn from the
 * component and props it has, as one made where components cannot render is, in one undo step.
 * An instance whose component fails to render is left as it is and named in what is returned.
 */
export async function drawStaleCodeInstances(editor: Editor): Promise<string[]> {
  const graph = editor.graph
  const drawn = new Map<string, CodeComponentRender>()
  const failures: string[] = []
  for (const instance of staleCodeInstances(graph)) {
    const component = readCodeComponent(instance)
    if (!component) continue
    try {
      drawn.set(instance.id, await renderedLayers(component))
    } catch (error) {
      failures.push(`${instance.name}: ${errorMessage(error)}`)
    }
  }
  // Another document opened while these rendered.
  if (drawn.size === 0 || editor.graph !== graph) return failures
  editor.recordEdit({ label: 'Draw components', selection: 'keep', ownStep: true }, () => {
    const pages = new Set<string>()
    for (const [id, layers] of drawn) {
      if (!graph.getNode(id)) continue
      setCodeInstanceLayers(graph, id, layers)
      const page = graph.pageOf(id)
      if (page) pages.add(page)
    }
    for (const pageId of pages) computeAllLayouts(graph, pageId)
  })
  editor.requestRender()
  return failures
}
