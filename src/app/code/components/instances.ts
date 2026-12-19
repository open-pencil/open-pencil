import { omit, pick, uniq } from 'es-toolkit'

import { ComponentRenderError, type ComponentHost } from '@open-pencil/code-components'
import type { ProjectComponent } from '@open-pencil/code-components/schema'
import type { Editor, EditorUndoStep } from '@open-pencil/core'
import {
  createCodeInstance,
  type CodeComponentRender,
  installCodeComponentRenderer,
  renderCodeComponent,
  setCodeInstanceLayers,
  staleCodeInstances
} from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codePropControls,
  codeSlotBoxes,
  codeSlotPlaceholderId,
  projectCodeComponent,
  readCodeComponent,
  withCodeComponent,
  withCodeSlot,
  type CodeComponent,
  type CodeComponentProp,
  type CodeSlotBox
} from '@open-pencil/scene-graph/code-components'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { createMutex } from '@open-pencil/std/async'
import { errorMessage } from '@open-pencil/std/errors'

import { componentLayers } from '@/app/code/components/host/layers'

export function isCodeComponentFile(fileName: string): boolean {
  return codeComponentFramework(fileName) !== undefined
}

/** What hears that a project's files changed, so its components may render otherwise now. */
const projectListeners = new Set<() => void>()

/** Calls `listener` whenever a project whose components were rendered changes; returns a stop. */
export function onProjectChanged(listener: () => void): () => void {
  projectListeners.add(listener)
  return () => projectListeners.delete(listener)
}

/** The session's hosts by name, each started with the first component it renders. */
const hosts = new Map<string, ComponentHost>()

/**
 * The host that renders `component`, loaded with the first component it renders: the compilers
 * the editor's own carries, or a frame of a project's dev server. A project's host at an address
 * the settings no longer name is taken down.
 */
async function componentHost(component: Pick<CodeComponent, 'module'>): Promise<ComponentHost> {
  const { componentHostName, createNamedHost } = await import('@/app/code/components/host')
  const name = componentHostName(component)
  for (const [other, host] of hosts) {
    if (other === '' || other === name) continue
    host.dispose()
    hosts.delete(other)
  }
  const host =
    hosts.get(name) ??
    createNamedHost(name, {
      onChanged: () => {
        for (const listener of projectListeners) listener()
      }
    })
  hosts.set(name, host)
  return host
}

/**
 * The components the project at the settings' dev server offers. It rejects when no dev server
 * with the plugin answers there.
 */
export async function projectComponents(): Promise<ProjectComponent[]> {
  const { componentHostName } = await import('@/app/code/components/host')
  const name = componentHostName({ module: '/' })
  const host = await componentHost({ module: '/' })
  try {
    return await host.list()
  } catch (error) {
    // A frame of a server that was not there never answers: the next try starts another.
    if (hosts.get(name) === host) hosts.delete(name)
    host.dispose()
    throw error
  }
}

/** The layers of what `component` renders with its props, in the session's host. */
async function hostRender(
  component: CodeComponent,
  slots: readonly CodeSlotBox[]
): Promise<CodeComponentRender> {
  const rendering = await componentHost(component)
  const mount = await rendering.mount(
    component,
    component.props,
    slots.map((box) => ({ ...box, id: codeSlotPlaceholderId(box.id) }))
  )
  try {
    const { snapshot } = mount.rendered
    if (!snapshot) throw new Error('The component host reported no render.')
    const layers = await componentLayers(snapshot, component.filename)
    return { layers, props: mount.rendered.props, slots: mount.rendered.slots }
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
async function renderedLayers(
  component: CodeComponent,
  slots: readonly CodeSlotBox[] = []
): Promise<CodeComponentRender> {
  const layers = await renderCodeComponent(component, slots)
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
  return placeComponent(
    editor,
    { framework, filename: file.name, source: file.source, props: {} },
    point
  )
}

/**
 * Places a project's component, named by its module, on the current page as a code instance
 * centred on `center`, drawn as it renders without props; the instance's id.
 */
export async function placeProjectComponent(
  editor: Editor,
  module: string,
  center: Vector
): Promise<string> {
  const component = projectCodeComponent(module)
  if (!component) throw new Error(`${module} is not a Vue or React component file`)
  try {
    return await placeComponent(editor, component, center, true)
  } catch (error) {
    // A component that needs props it was not given is placed with an empty value for each.
    const props = error instanceof ComponentRenderError ? requiredProps(error.props) : {}
    if (Object.keys(props).length === 0) throw error
    return placeComponent(editor, { ...component, props }, center, true)
  }
}

/** An empty value of each type a prop may declare, which a component placed without props gets. */
const EMPTY_PROP_VALUES: Record<string, (name: string) => unknown> = {
  // Its own name, so the text it becomes is there to see.
  String: (name) => name,
  Number: () => 0,
  Boolean: () => false,
  Array: () => [],
  Object: () => ({})
}

/** A value for each prop among `declared` that is required, by the first type it declares. */
function requiredProps(declared: readonly CodeComponentProp[]): CodeComponent['props'] {
  const props: CodeComponent['props'] = {}
  for (const prop of declared) {
    const type = prop.types.at(0)
    if (!prop.required || type === undefined || !Object.hasOwn(EMPTY_PROP_VALUES, type)) continue
    props[prop.name] = EMPTY_PROP_VALUES[type](prop.name)
  }
  return props
}

/** Places `component` at `point`: its top-left corner there, or its centre when `centred`. */
async function placeComponent(
  editor: Editor,
  component: CodeComponent,
  point: Vector,
  centred = false
): Promise<string> {
  // Rendered before the edit, so edits made meanwhile stay out of its undo step.
  const layers = await renderedLayers(component)
  const pageId = editor.state.currentPageId
  const id = editor.recordEdit({ label: 'Place component', selection: 'restore' }, () => {
    const instance = createCodeInstance(editor.graph, pageId, component, point)
    setCodeInstanceLayers(editor.graph, instance.id, layers)
    computeAllLayouts(editor.graph, pageId)
    const placed = editor.graph.getNode(instance.id)
    if (centred && placed) {
      editor.graph.updateNode(instance.id, {
        x: point.x - placed.width / 2,
        y: point.y - placed.height / 2
      })
    }
    editor.select([instance.id])
    return instance.id
  })
  editor.requestRender()
  return id
}

/** Changes to a component take turns, so a slow render never lands over a later one. */
const componentChanges = createMutex()

/**
 * The selection with each rendered layer of the instances in `redrawn` given as its instance: a
 * render replaces those layers, and its component stays selected.
 */
function selectionPastRedraw(editor: Editor, redrawn: (instanceId: string) => boolean): string[] {
  return uniq(
    [...editor.state.selectedIds].map((id) => {
      const node = editor.graph.getNode(id)
      const frame = node && inspectedFrame(editor.graph, node)
      return frame && redrawn(frame.id) ? frame.id : id
    })
  )
}

/**
 * Records `draw`, which replaces what instances rendered, as the document's own step: it runs
 * also while a rendered layer is selected to be read, and leaves that layer's instance selected.
 */
function recordRedraw(
  editor: Editor,
  options: Parameters<Editor['recordEdit']>[0],
  redrawn: (instanceId: string) => boolean,
  draw: () => void
): void {
  const selected = selectionPastRedraw(editor, redrawn)
  editor.asHost(() => editor.recordEdit(options, draw))
  if (selected.some((id) => !editor.state.selectedIds.has(id))) editor.select(selected)
  editor.requestRender()
}

/** The newest change of each run of typing, by instance and the run's key. */
const typedTurns = new Map<string, number>()

/**
 * Renders a code instance again as the component `change` makes of the one it has once its turn
 * comes, and replaces its sublayers, as one undo step.
 */
async function changeCodeInstance(
  editor: Editor,
  id: string,
  label: string,
  change: (component: CodeComponent) => CodeComponent,
  coalesceKey?: string
): Promise<void> {
  const run = coalesceKey ? `${id}:${coalesceKey}` : undefined
  const turn = run ? (typedTurns.get(run) ?? 0) + 1 : 0
  if (run) typedTurns.set(run, turn)
  await componentChanges.run(async () => {
    // Typed past while it waited: the later change renders what the field holds now.
    if (run && typedTurns.get(run) !== turn) return
    if (run) typedTurns.delete(run)
    const before = editor.graph.getNode(id)
    const current = before && readCodeComponent(before)
    if (!current) throw new Error('The layer is not a code instance')
    const component = change(current)
    const render = await renderedLayers(component, codeSlotBoxes(editor.graph, id))
    recordRedraw(
      editor,
      { label, selection: 'keep', ownStep: true, coalesceKey },
      (instanceId) => instanceId === id,
      () => {
        const instance = editor.graph.getNode(id)
        // Deleted while its component rendered.
        if (!instance) return
        editor.graph.updateNode(id, { pluginData: withCodeComponent(instance, component) })
        setCodeInstanceLayers(editor.graph, id, render)
        const pageId = editor.graph.pageOf(id)
        if (pageId) computeAllLayouts(editor.graph, pageId)
      }
    )
  })
}

function changeCodeInstanceProps(
  editor: Editor,
  id: string,
  change: (props: CodeComponent['props']) => CodeComponent['props'],
  coalesceKey?: string
): Promise<void> {
  return changeCodeInstance(
    editor,
    id,
    'Change component props',
    (component) => ({ ...component, props: change(component.props) }),
    coalesceKey
  )
}

/**
 * Renders a code instance again from `source` in place of its component's, and keeps it as the
 * component's source once it renders; source that fails to compile or render leaves the instance
 * as it is and rejects with why.
 */
export function setCodeInstanceSource(editor: Editor, id: string, source: string): Promise<void> {
  return changeCodeInstance(editor, id, 'Change component source', (component) => ({
    ...component,
    source
  }))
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
 * leaves the component its default. Calls that share a `coalesceKey`, as a field's while someone
 * types, make one undo step together, and only the newest of those waiting renders.
 */
export function setCodeInstanceProp(
  editor: Editor,
  id: string,
  name: string,
  value: unknown,
  coalesceKey?: string
): Promise<void> {
  return changeCodeInstanceProps(
    editor,
    id,
    (props) => (value === undefined ? omit(props, [name]) : { ...props, [name]: value }),
    coalesceKey
  )
}

/**
 * Takes off every prop a code instance sets that its component does not require, so the component
 * renders with its defaults.
 */
export function resetCodeInstanceProps(editor: Editor, id: string): Promise<void> {
  const node = editor.graph.getNode(id)
  const required = node
    ? codePropControls(node).flatMap((control) => (control.required ? [control.name] : []))
    : []
  return changeCodeInstanceProps(editor, id, (props) => pick(props, required))
}

/** Deletes the layers that are content of `slot` of a code instance, as one undo step. */
export function clearCodeSlot(editor: Editor, instanceId: string, slot: string): void {
  editor.recordEdit({ label: 'Delete slot content', selection: 'clear' }, () => {
    for (const box of codeSlotBoxes(editor.graph, instanceId)) {
      if (box.slot === slot) editor.graph.deleteNode(box.id)
    }
  })
}

/** The size of a frame added as slot content, before it is given layers. */
const NEW_SLOT_FRAME = { width: 120, height: 40 }

/**
 * Adds an empty frame to a code instance as content of `slot` and selects it; the id of the
 * frame. The component gives it a place when the instance is drawn again, within the same step.
 */
export function addCodeSlotFrame(editor: Editor, instanceId: string, slot: string): string {
  return editor.recordEdit({ label: 'Add slot content', selection: 'restore' }, () => {
    const frame = editor.graph.createNode('FRAME', instanceId, {
      name: slot,
      ...NEW_SLOT_FRAME,
      fills: [],
      clipsContent: false
    })
    editor.graph.updateNode(frame.id, { pluginData: withCodeSlot(frame, slot) })
    editor.select([frame.id])
    return frame.id
  })
}

/** How stale code instances are drawn again. */
export interface DrawStaleOptions {
  /** The step the redraw answers, which it joins; without one it is a step of its own. */
  joinStep?: EditorUndoStep
  /** Instances to leave, as those whose component failed with what they have now. */
  skip?: (instance: SceneNode) => boolean
  /**
   * Draws every component of a project again, stale or not: its files changed, which nothing in
   * the document says.
   */
  project?: boolean
  /**
   * The document is being opened: drawing it is part of showing it, not an edit to undo, which
   * would leave its components empty.
   */
  opening?: boolean
}

/** The code instances whose component is a project's module. */
function projectCodeInstances(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.type === 'COMPONENT_RENDER' && readCodeComponent(node)?.module !== undefined
  )
}

/** A code instance whose component failed to render, and why. */
export interface CodeInstanceFailure {
  id: string
  message: string
}

/**
 * Draws again every code instance of the document whose sublayers are not drawn from the
 * component, props, and slot content it has: one made where components cannot render, or whose
 * slot content changed size. An instance whose component fails to render is left as it is and
 * returned with why.
 */
export function drawStaleCodeInstances(
  editor: Editor,
  options: DrawStaleOptions = {}
): Promise<CodeInstanceFailure[]> {
  return componentChanges.run(async () => {
    const failures = new Map<string, CodeInstanceFailure>()
    // A component that is slot content of another changes that one's slot when it is drawn.
    for (let pass = 0; pass < MAX_DRAW_PASSES; pass++) {
      const drawn = await drawStalePass(editor, {
        ...options,
        // A project's components are all drawn once; what that makes stale follows as usual.
        project: options.project === true && pass === 0,
        skip: (instance) => failures.has(instance.id) || (options.skip?.(instance) ?? false)
      })
      for (const failure of drawn.failures) failures.set(failure.id, failure)
      if (!drawn.changed) break
    }
    return [...failures.values()]
  })
}

/** How deep code components nest as each other's slot content before drawing stops following. */
const MAX_DRAW_PASSES = 4

/** Draws the instances stale now; whether any was drawn, and those whose component failed. */
async function drawStalePass(
  editor: Editor,
  options: DrawStaleOptions
): Promise<{ changed: boolean; failures: CodeInstanceFailure[] }> {
  const graph = editor.graph
  const drawn = new Map<string, CodeComponentRender>()
  const failures: CodeInstanceFailure[] = []
  const instances = options.project ? projectCodeInstances(graph) : staleCodeInstances(graph)
  for (const instance of instances) {
    const component = readCodeComponent(instance)
    if (!component || options.skip?.(instance)) continue
    try {
      drawn.set(instance.id, await renderedLayers(component, codeSlotBoxes(graph, instance.id)))
    } catch (error) {
      failures.push({ id: instance.id, message: `${instance.name}: ${errorMessage(error)}` })
    }
  }
  // Another document opened while these rendered.
  if (drawn.size === 0 || editor.graph !== graph) return { changed: false, failures }
  const draw = () => {
    const pages = new Set<string>()
    for (const [id, layers] of drawn) {
      if (!graph.getNode(id)) continue
      setCodeInstanceLayers(graph, id, layers)
      const page = graph.pageOf(id)
      if (page) pages.add(page)
    }
    for (const pageId of pages) computeAllLayouts(graph, pageId)
  }
  if (options.opening) {
    editor.asHost(draw)
    return { changed: true, failures }
  }
  const step = options.joinStep ? { joinStep: options.joinStep } : { ownStep: true }
  recordRedraw(
    editor,
    { label: 'Draw components', selection: 'keep', ...step },
    (instanceId) => drawn.has(instanceId),
    draw
  )
  return { changed: true, failures }
}
