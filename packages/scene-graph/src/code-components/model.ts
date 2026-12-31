import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { omit, uniq } from 'es-toolkit'
import { parseFilename } from 'ufo'
import * as v from 'valibot'

import type { SceneGraph } from '../graph'
import { isVisibleNonZeroPaint } from '../paints/shows'
import { readPluginData, withoutPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import {
  codeSlotSchema,
  codeSourceSchema,
  type CodeComponent,
  type CodeComponentFramework,
  type CodeComponentProp,
  type CodeModuleExport,
  type CodePropOption,
  type CodePropPresentation,
  type CodeSlotBox
} from './schema'

type WithPluginData = Pick<SceneNode, 'pluginData'>

/** The framework a component file is written for, by its extension. */
const FRAMEWORK_BY_EXTENSION: Record<string, CodeComponentFramework> = {
  vue: 'vue',
  tsx: 'react',
  jsx: 'react'
}

/** The extensions of the files a code component may be, without their dots. */
export const CODE_COMPONENT_EXTENSIONS = Object.keys(FRAMEWORK_BY_EXTENSION)

/** The framework a component file is written for, or undefined for any other file. */
export function codeComponentFramework(filename: string): CodeComponentFramework | undefined {
  const extension = filename.toLowerCase().split('.').pop() ?? ''
  return Object.hasOwn(FRAMEWORK_BY_EXTENSION, extension)
    ? FRAMEWORK_BY_EXTENSION[extension]
    : undefined
}

/** The name a module's default export goes by among its exports. */
export const DEFAULT_CODE_EXPORT = 'default'

/**
 * What names one component of a project, as its setup module lists it: its module, and the name
 * it is exported by after a `#`, such as `/src/ui/card.tsx#CardTitle`.
 */
export function codeModuleExportKey({ module, export: named }: CodeModuleExport): string {
  return named === undefined ? module : `${module}#${named}`
}

/** Whether a file is one a code component may be, by its name. */
export function isCodeComponentFile(filename: string): boolean {
  return codeComponentFramework(filename) !== undefined
}

/**
 * A project's component drawn with `props`: its file is the module's, which says its framework;
 * nothing for a module that is no component file.
 */
export function projectCodeComponent(
  { module, export: named }: CodeModuleExport,
  props: CodeComponent['props'] = {}
): CodeComponent | undefined {
  const filename = parseFilename(module, { strict: false })
  const framework = filename === undefined ? undefined : codeComponentFramework(filename)
  if (!filename || !framework) return undefined
  const component = { framework, filename, source: '', module, props }
  return named === undefined ? component : { ...component, export: named }
}

/**
 * What a code instance is called until it is named: the name its module exports it by, else its
 * file's name without the extension.
 */
export function codeComponentName(component: Pick<CodeComponent, 'filename' | 'export'>): string {
  return component.export ?? (component.filename.replace(/\.[^.]+$/, '') || component.filename)
}

/** The side of a code instance not drawn yet, which stands in for its component's size. */
export const UNDRAWN_COMPONENT_RENDER_SIZE = 100

/**
 * A new code instance for `component`, not drawn yet: named by its file, with no paint of its
 * own, and `props` over both.
 */
export function createCodeInstance(
  graph: SceneGraph,
  parentId: string,
  component: CodeComponent,
  props: Partial<SceneNode> = {}
): SceneNode {
  return graph.createNode('COMPONENT_RENDER', parentId, {
    name: codeComponentName(component),
    width: UNDRAWN_COMPONENT_RENDER_SIZE,
    height: UNDRAWN_COMPONENT_RENDER_SIZE,
    fills: [],
    clipsContent: false,
    ...props,
    pluginData: withCodeComponent({ pluginData: props.pluginData ?? [] }, component)
  })
}

/** The slot content goes to when it names none. */
export const DEFAULT_CODE_SLOT = 'default'

/** The slot a child of a code instance is content of, or null for a layer the component rendered. */
export function readCodeSlot(node: WithPluginData): string | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeSlot) ?? null
}

/** The layer's plugin data marked as content of `slot`. */
export function withCodeSlot(node: WithPluginData, slot: string): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeSlot, slot)
}

/**
 * The attribute an element a component rendered says its place in the source with, as
 * `line:column`; the HTML importer keeps it on the layer it builds from the element.
 */
export const CODE_SOURCE_ATTRIBUTE = 'data-op-source'

/** A place in a component's source, both counted from one. */
export interface CodeSourcePosition {
  line: number
  column: number
}

/** `position` as the attribute and a layer's data write it. */
export function codeSourceText({ line, column }: CodeSourcePosition): string {
  return `${line}:${column}`
}

/** Where in its component's source the layer's element is written, if it says. */
export function readCodeSource(node: WithPluginData): CodeSourcePosition | null {
  const text = readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeSource)
  if (!text) return null
  const [line, column] = text.split(':').map(Number)
  return { line, column }
}

/**
 * The layer's plugin data saying its element is written at `source`, an element's
 * `CODE_SOURCE_ATTRIBUTE`; an element without one, or with one that is no position, adds nothing.
 */
export function withCodeSource(
  node: WithPluginData,
  source: string | undefined
): SceneNode['pluginData'] {
  const position = v.safeParse(codeSourceSchema, source)
  if (!position.success) return node.pluginData
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeSource, position.output)
}

/** A layer a code instance rendered from an element that says where its source writes it. */
export interface CodeSourceLayer {
  id: string
  source: CodeSourcePosition
}

/**
 * The layers a code instance rendered that say where their source is, in layer order; slot
 * content is the document's own and has none.
 */
export function codeSourceLayers(graph: SceneGraph, instanceId: string): CodeSourceLayer[] {
  const layers: CodeSourceLayer[] = []
  const visit = (node: SceneNode) => {
    if (readCodeSlot(node) !== null) return
    const source = readCodeSource(node)
    if (source) layers.push({ id: node.id, source })
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  for (const child of graph.getChildren(instanceId)) visit(child)
  return layers
}

/** A code instance's slot content, in layer order: the children that are layers of their own. */
export function codeSlotBoxes(graph: SceneGraph, instanceId: string): CodeSlotBox[] {
  return graph.getChildren(instanceId).flatMap((child) => {
    const slot = readCodeSlot(child)
    return slot === null ? [] : [{ id: child.id, slot, width: child.width, height: child.height }]
  })
}

const SLOT_PLACEHOLDER_PREFIX = 'op-slot-layer-'

/**
 * The `id` of the element that stands in for a slot layer where its component renders. The HTML
 * importer names a layer by its element's `id`, so the layer built from it is found by this.
 */
export function codeSlotPlaceholderId(layerId: string): string {
  return `${SLOT_PLACEHOLDER_PREFIX}${layerId}`
}

/** `boxes` as the elements that stand in for them where their component renders. */
export function codeSlotPlaceholderBoxes(boxes: readonly CodeSlotBox[]): CodeSlotBox[] {
  return boxes.map((box) => ({ ...box, id: codeSlotPlaceholderId(box.id) }))
}

/** The slot layer a rendered layer named `name` stands in for, or undefined for any other. */
export function codeSlotPlaceholderLayer(name: string): string | undefined {
  return name.startsWith(SLOT_PLACEHOLDER_PREFIX)
    ? name.slice(SLOT_PLACEHOLDER_PREFIX.length)
    : undefined
}

/**
 * A hash of everything a component's render depends on that the document holds: its file and
 * source or the project module it is, its props, and the slot and size of each layer that is its
 * slot content. A project's module can change without it; its host says when.
 */
export function codeComponentKey(
  component: CodeComponent,
  slots: readonly CodeSlotBox[] = []
): string {
  const { framework, filename, source, props, module } = component
  const content = slots.map(({ id, slot, width, height }) => [id, slot, width, height])
  // A component with no module hashes as it did before modules were kept, and a module's default
  // export as before its other exports were.
  const exported = component.export === undefined ? [] : [component.export]
  const file =
    module === undefined ? [framework, filename, source] : [framework, module, ...exported]
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([...file, props, content]))))
}

/** A hash of the file or module a component is, whatever its props and slot content. */
export function codeComponentFileKey(component: CodeComponent): string {
  return codeComponentKey({ ...component, props: {} })
}

/**
 * Whether a code instance's sublayers were drawn from another source, other props, or other slot
 * content than it has now, or never drawn, as when it was made where no component can render.
 */
export function isCodeInstanceStale(graph: SceneGraph, node: SceneNode): boolean {
  const key = codeInstanceKey(graph, node)
  if (key === undefined) return false
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeRender)?.key !== key
}

/** The `codeComponentKey` of the component and slot content a code instance has now. */
export function codeInstanceKey(graph: SceneGraph, node: SceneNode): string | undefined {
  const component = readCodeComponent(node)
  return component ? codeComponentKey(component, codeSlotBoxes(graph, node.id)) : undefined
}

/**
 * The layer's plugin data marked as drawn from what `key` is the `codeComponentKey` of, by
 * default the component and slot content it has now, the component having declared `props` when
 * it rendered. A key of what the layer no longer has leaves it stale, to be drawn again.
 */
export function withCodeRender(
  graph: SceneGraph,
  node: SceneNode,
  props: readonly CodeComponentProp[] = [],
  slots: readonly string[] = [],
  key = codeInstanceKey(graph, node)
): SceneNode['pluginData'] {
  if (key === undefined) return node.pluginData
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeRender, {
    key,
    props: [...props],
    // A slot a layer could not be marked as content of is left out, not the whole record.
    slots: slots.filter((slot) => v.is(codeSlotSchema, slot))
  })
}

/** One slot of a code instance as a panel shows it, with the layers that are its content. */
export interface CodeSlotRow {
  slot: string
  layerIds: string[]
}

/**
 * The slots of a code instance as a panel shows them: those its component's source declared when
 * it last rendered, in its order, then any other its layers are content of. A React component's
 * source names no slots, and its `children` are the default one, so that is always among them.
 */
export function codeSlotRows(graph: SceneGraph, node: SceneNode): CodeSlotRow[] {
  const component = readCodeComponent(node)
  if (!component) return []
  const declared = readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeRender)?.slots ?? []
  const boxes = codeSlotBoxes(graph, node.id)
  const names = uniq([
    ...(component.framework === 'react' ? [DEFAULT_CODE_SLOT] : []),
    ...declared,
    ...boxes.map((box) => box.slot)
  ])
  return names.map((slot) => ({
    slot,
    layerIds: boxes.filter((box) => box.slot === slot).map((box) => box.id)
  }))
}

/** How a prop of a code instance is edited: by the type its component declares, else its value's. */
export type CodePropKind = 'text' | 'number' | 'toggle' | 'select' | 'color' | 'json'

/** One prop of a code instance as a panel edits it, shown as its component says to show it. */
export interface CodePropControl extends Omit<CodePropPresentation, 'control'> {
  name: string
  kind: CodePropKind
  /** What the component renders with: the instance's value, else the declared default. */
  value: unknown
  /** Whether the instance sets it, rather than leaving the component its default. */
  set: boolean
  required: boolean
  /** The values a `select` is picked from. */
  options?: readonly CodePropOption[]
}

/** What a prop declares that a control reads another way, or not at all. */
const NOT_SHOWN = ['types', 'default', 'options', 'control'] as const

const KIND_BY_CONSTRUCTOR: Partial<Record<string, CodePropKind>> = {
  String: 'text',
  Number: 'number',
  Boolean: 'toggle'
}

function valueKind(value: unknown): CodePropKind {
  if (typeof value === 'string') return 'text'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'toggle'
  return 'json'
}

/**
 * A prop whose type names its values is picked from them; a colour, which is written as text, is
 * picked as one unless it holds something else; one that takes one declared type is edited as
 * it; any other as its value is.
 */
function controlKind(prop: CodeComponentProp, value: unknown): CodePropKind {
  if (prop.options !== undefined && prop.options.length > 0) return 'select'
  if (prop.control === 'color' && (value === undefined || typeof value === 'string')) {
    return 'color'
  }
  const [only, ...rest] = prop.types
  const declared = rest.length === 0 ? KIND_BY_CONSTRUCTOR[only] : undefined
  if (declared) return declared
  return value === undefined ? 'json' : valueKind(value)
}

/**
 * The props of a code instance as a panel edits them: those its component declared when it last
 * rendered, in its order, then any the instance sets besides. A prop that takes only a function,
 * as an event handler, is left out, since a document holds plain data.
 */
export function codePropControls(node: WithPluginData): CodePropControl[] {
  const component = readCodeComponent(node)
  if (!component) return []
  const declared = readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeRender)?.props ?? []
  const controls: CodePropControl[] = []
  for (const prop of declared) {
    if (prop.types.length > 0 && prop.types.every((type) => type === 'Function')) continue
    const set = Object.hasOwn(component.props, prop.name)
    const value = set ? component.props[prop.name] : prop.default
    controls.push({
      ...omit(prop, NOT_SHOWN),
      name: prop.name,
      kind: controlKind(prop, value),
      value,
      set,
      required: prop.required,
      ...(prop.options === undefined ? {} : { options: prop.options })
    })
  }
  const names = new Set(declared.map((prop) => prop.name))
  for (const [name, value] of Object.entries(component.props)) {
    if (names.has(name)) continue
    controls.push({ name, kind: valueKind(value), value, set: true, required: false })
  }
  return controls
}

/**
 * Whether nothing of what a code instance drew shows: its component rendered nothing, as a closed
 * dialog does, or only boxes without paint, as a card's content before it has any.
 */
export function codeInstanceDrawsNothing(graph: SceneGraph, id: string): boolean {
  return graph.getChildren(id).every((layer) => {
    if (!layer.visible) return true
    const drawn =
      layer.type === 'TEXT' ? layer.text.trim() !== '' : layer.width > 0 && layer.height > 0
    const shows =
      [...layer.fills, ...layer.strokes].some(isVisibleNonZeroPaint) ||
      layer.effects.some((effect) => effect.visible)
    if (drawn && shows) return false
    return codeInstanceDrawsNothing(graph, layer.id)
  })
}

/** The component a code instance draws, or null for any other layer or unreadable data. */
export function readCodeComponent(node: WithPluginData): CodeComponent | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeComponent) ?? null
}

/** The layer's plugin data with the component it draws set. */
export function withCodeComponent(
  node: WithPluginData,
  component: CodeComponent
): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeComponent, component)
}

/**
 * Makes a code instance a plain frame that keeps the layers it drew, which are then edited as any
 * others; it no longer follows its component.
 */
export function detachCodeInstance(graph: SceneGraph, id: string): void {
  const node = graph.getNode(id)
  if (node?.type !== 'COMPONENT_RENDER') return
  // Changed through the graph, so what follows the document's changes, as a save of an opened
  // file does, hears of it. A layer read from a `.fig` file also keeps the type it was saved as,
  // which would make it a code instance again when the file is next opened.
  graph.updateNode(id, {
    type: 'FRAME',
    pluginData: withoutPluginData(node.pluginData, [
      OPEN_PENCIL_PLUGIN_DATA.codeComponent,
      OPEN_PENCIL_PLUGIN_DATA.codeRender,
      OPEN_PENCIL_PLUGIN_DATA.nodeType
    ])
  })
}
