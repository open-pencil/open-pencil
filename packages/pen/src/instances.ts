import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { generateId, type SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  detachInstance,
  INSTANCE_OVERRIDE_FIELDS,
  instanceLayerLineage,
  instanceLayerSource,
  isInstanceLayerId,
  parseInstanceLayerId,
  populateInstanceChildren,
  recordInstanceOverride,
  resolveCopyPath,
  swapInstanceComponent
} from '@open-pencil/scene-graph/instances'
import { isNumericVariableBindingField } from '@open-pencil/scene-graph/variables'

import {
  applyPenProperties,
  createSceneNode,
  fieldsSetBy,
  resolveComponent,
  type Build
} from './nodes'
import type { PenNode, PenOverride } from './schema'
import type { Theme } from './variables'
import { referencedComponent } from './variants'

/** Fills an instance read from `.pen`, after the instances inside its component. */
type Populate = (id: string) => void

/**
 * The layer an override's key names: pen.dev IDs separated by `/`, each one inside the copy the
 * one before it names. A frame on the way names no instance, so the layers after it are still the
 * enclosing instance's.
 */
function resolvePath(build: Build, instance: SceneNode, path: string): SceneNode | undefined {
  let scope = instance
  let found: SceneNode | undefined = instance
  for (const id of path.split('/')) {
    const layer = scope
    found = layersNamed(build, id)
      .map((layerId) => resolveCopyPath(build.graph, layer, [layerId]))
      .find((node) => node !== undefined)
    if (!found) return undefined
    if (found.type === 'INSTANCE') scope = found
  }
  return found
}

/** The layer ids a pen.dev ID names: its own, and those of layers a detach made from it. */
function layersNamed(build: Build, id: string): string[] {
  const ids = [id]
  for (const [layerId, penId] of build.copiedFrom) if (ids.includes(penId)) ids.push(layerId)
  return ids
}

/** A theme laid over another, axis by axis. The one on top wins where both set an axis. */
function mergeTheme(base: Theme | undefined, overlay: Theme): Theme {
  return { ...base, ...overlay }
}

/** The themes from the page down through `id`, as each layer was read. */
function themesThrough(build: Build, id: string): Theme[] {
  const chain: Theme[] = []
  for (
    let current: string | null = id;
    current;
    current = build.graph.getNode(current)?.parentId ?? null
  ) {
    const theme = build.effective.get(current)?.theme
    if (theme) chain.unshift(theme)
  }
  return chain
}

/** Runs `apply` in the merged theme of a layer's ancestors, as the layer was read in. */
export function inAncestorThemes<T>(build: Build, node: SceneNode, apply: () => T): T {
  const leave = (node.parentId ? themesThrough(build, node.parentId) : []).map((theme) =>
    build.ctx.enterTheme(theme)
  )
  try {
    return apply()
  } finally {
    for (const exit of leave.toReversed()) exit()
  }
}

/** Runs `apply` in the themes a layer is read in: its ancestors', then `theme`, its own. */
export function inLayerThemes<T>(
  build: Build,
  node: SceneNode,
  theme: Theme | undefined,
  apply: () => T
): T {
  return inAncestorThemes(build, node, () => {
    const leave = theme ? build.ctx.enterTheme(theme) : undefined
    try {
      return apply()
    } finally {
      leave?.()
    }
  })
}

function replaceLayer(
  build: Build,
  target: SceneNode,
  replacement: PenOverride,
  populate: Populate
): void {
  const { graph } = build
  const parentId = target.parentId
  if (!parentId) return
  if (swapLayer(build, target, replacement, populate)) return
  const index = graph.getNode(parentId)?.childIds.indexOf(target.id) ?? -1
  const pen: PenNode = {
    ...replacement,
    type: replacement.type ?? 'frame',
    id: replacement.id ?? generateId()
  }
  inAncestorThemes(build, target, () => {
    graph.deleteNode(target.id)
    const id = createSceneNode(pen, parentId, build)
    if (id && index >= 0) graph.insertChildAt(id, parentId, index)
    // The parent's layers changed; a replacement that is itself an instance stays one.
    if (id) build.replaced.add(parentId)
  })
}

/**
 * Swaps a nested instance an override replaces with an instance of another component for that
 * component, as Figma's instance swap does, so the instances holding it stay instances. The
 * replacement's own fields and overrides then apply to the swapped layer. Returns whether it
 * swapped; any other replacement changes the layers of the instance holding it.
 */
function swapLayer(
  build: Build,
  target: SceneNode,
  replacement: PenOverride,
  populate: Populate
): boolean {
  const { graph, effective, instances } = build
  const referenced = referencedComponent(replacement, build.components)
  const component = referenced && resolveComponent(referenced, build)
  if (target.type !== 'INSTANCE' || replacement.type !== 'ref' || component?.type !== 'frame')
    return false
  populate(component.id)
  for (const nested of instances.keys()) {
    if (graph.isDescendant(nested, component.id)) populate(nested)
  }
  swapInstanceComponent(graph, target.id, component.id)
  if (graph.getNode(target.id)?.componentId !== component.id) return false
  const {
    children: _children,
    reusable: _reusable,
    descendants: _descendants,
    ...fields
  } = component
  const { ref: _ref, type: _type, id: _id, descendants, ...own } = replacement
  // The replacement's theme is part of the theme its copies are read in, as a ref's theme is.
  const theme = own.theme ? mergeTheme(fields.theme, own.theme) : fields.theme
  effective.set(
    target.id,
    theme ? { ...fields, id: target.id, theme } : { ...fields, id: target.id }
  )
  inheritCopyFields(build, target, descendantThemes(build, target, descendants))
  overrideLayer(build, target, own)
  applyDescendants(build, target, descendants, populate)
  return true
}

/** The override fields of `target` that differ from `before`, a snapshot taken by `snapshotFields`. */
function changedFields(target: SceneNode, before: Partial<SceneNode>) {
  return INSTANCE_OVERRIDE_FIELDS.filter((field) => !isEqual(before[field], target[field]))
}

function snapshotFields(node: SceneNode): Partial<SceneNode> {
  return structuredClone(pick(node, INSTANCE_OVERRIDE_FIELDS))
}

/**
 * Records as the instance's overrides the fields an override set or changed on a copy, so they
 * survive the instance's next sync and a save, as an edit made in the editor would.
 */
function recordChangedFields(
  graph: SceneGraph,
  target: SceneNode,
  before: Partial<SceneNode>,
  override: PenOverride
): void {
  recordInstanceOverride(graph, target.id, [
    ...changedFields(target, before),
    ...fieldsSetBy(override)
  ])
}

/**
 * Records as the instance's own overrides the fields its `ref` sets or makes differ from its
 * component's. A size counts only when the `ref` sets it: otherwise it is the layout's, which
 * follows the component's.
 */
function recordOwnFields(graph: SceneGraph, instance: SceneNode, ref: PenNode): void {
  const component = instance.componentId ? graph.getNode(instance.componentId) : undefined
  if (!component) return
  const changed = INSTANCE_OVERRIDE_FIELDS.filter(
    (field) =>
      (field !== 'width' || 'width' in ref) &&
      (field !== 'height' || 'height' in ref) &&
      !isEqual(instance[field], component[field])
  )
  recordInstanceOverride(graph, instance.id, [...changed, ...fieldsSetBy(ref)])
}

function overrideLayer(build: Build, target: SceneNode, override: PenOverride): void {
  const { graph, effective } = build
  const base = effective.get(target.id) ?? { type: 'frame', id: target.id }
  const { descendants: _descendants, children, ...fields } = override
  const merged: PenNode = { ...base, ...fields, type: base.type, id: base.id }
  // A theme names axes. It merges over the layer's own, as a ref's theme does.
  if (fields.theme) merged.theme = mergeTheme(base.theme, fields.theme)
  const before = snapshotFields(target)
  inLayerThemes(build, target, merged.theme, () => {
    // Children that replace the layer's own decide its size, as a fit_content(N) fallback holds
    // only while the layer is empty, so the old ones go first.
    if (children) for (const childId of target.childIds) graph.deleteNode(childId)
    applyPenProperties(target, children ? { ...merged, children } : merged, build)
    recordChangedFields(graph, target, before, fields)
    if (children) {
      for (const child of children) createSceneNode(child, target.id, build)
      build.replaced.add(target.id)
    }
  })
}

/**
 * Detaches the instances holding a layer whose children an override replaced. An instance keeps
 * its component's layers, overriding their fields but never replacing them, so such an instance
 * becomes a frame that keeps what it shows, as detaching it in Figma does.
 */
function detachReplacingInstances(build: Build): void {
  const { graph } = build
  // Detaching an instance renames the copies inside it, so the layers are held, not their ids.
  const replaced = [...build.replaced].flatMap((id) => graph.getNode(id) ?? [])
  for (const layer of replaced) {
    // The outermost instance first: detaching it makes the ones inside it instances of their own.
    for (let outermost = outermostInstance(graph, layer); outermost;) {
      detachTracked(build, outermost)
      outermost = outermostInstance(graph, layer)
    }
  }
  build.replaced.clear()
}

/** The outermost instance `layer` sits in, itself included. */
function outermostInstance(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  let outermost: SceneNode | undefined
  graph.closest(layer.id, (node) => {
    if (node.type === 'INSTANCE') outermost = node
    return false
  })
  return outermost
}

/**
 * Detaches `instance`, which gives the copies inside it ids of their own, and moves what the
 * build records about those layers to their new ids.
 */
function detachTracked(build: Build, instance: SceneNode): void {
  const layers = [instance, ...descendantLayers(build.graph, instance)].map(
    (node) => [node, node.id] as const
  )
  detachInstance(build.graph, instance.id)
  const renames = new Map(layers.flatMap(([node, id]) => (node.id === id ? [] : [[id, node.id]])))
  if (renames.size > 0) renameBuildRecords(build, renames)
  // A layer that stops being a copy is still named in override paths by the layer it copied.
  for (const [id, renamed] of renames) {
    const copied = parseInstanceLayerId(id)?.path.at(-1)
    if (copied && !isInstanceLayerId(renamed)) build.copiedFrom.set(renamed, copied)
  }
}

function descendantLayers(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return graph.getChildren(node.id).flatMap((child) => [child, ...descendantLayers(graph, child)])
}

/** Moves what the build records by layer id to the layers' new ids, keeping reading order. */
function renameBuildRecords(build: Build, renames: ReadonlyMap<string, string>): void {
  const rename = (id: string) => renames.get(id) ?? id
  const renameKeys = <T>(map: Map<string, T>) => {
    const entries = [...map].map(([id, value]) => [rename(id), value] as const)
    map.clear()
    for (const [id, value] of entries) map.set(id, value)
  }
  const renameItems = (set: Set<string>) => {
    const items = [...set].map(rename)
    set.clear()
    for (const id of items) set.add(id)
  }
  renameKeys(build.effective)
  renameKeys(build.instances)
  renameKeys(build.placements)
  renameKeys(build.copiedFrom)
  renameItems(build.groupIds)
  renameItems(build.aroundIds)
  renameItems(build.replaced)
}

/**
 * Whether a sync resolves `field` again from its binding in the copy's mode. A number and a paint
 * colour do; a clip does not, so a theme that changed it has to be kept as an override.
 */
function syncResolvesBinding(node: SceneNode, field: string): boolean {
  if (
    (field === 'fills' || field === 'strokes') &&
    Object.keys(node.boundVariables).some((key) => key.startsWith(`${field}/`))
  ) {
    return true
  }
  return isNumericVariableBindingField(field) && Object.hasOwn(node.boundVariables, field)
}

/**
 * Records what a theme re-read changed on `copy` and a sync would not resolve again. The re-read
 * runs before an override snapshots the copy, so the snapshot already holds the new clip and would
 * record only the theme axes.
 */
function recordThemeResolvedFields(
  graph: SceneGraph,
  copy: SceneNode,
  before: Partial<SceneNode>
): void {
  const changed = changedFields(copy, before).filter((field) => !syncResolvesBinding(copy, field))
  recordInstanceOverride(graph, copy.id, changed)
}

/** The `ref` node read from the file that a copy of an instance copies, through copies of copies. */
function sourceRef(build: Build, copy: SceneNode): PenNode | undefined {
  for (const source of instanceLayerLineage(build.graph, copy)) {
    const ref = build.instances.get(source.id)
    if (ref) return ref
  }
  return undefined
}

/**
 * The ref an override's `variant` makes of a nested instance of a `variants` node: the one it
 * copies, switched to that variant, which replaces the one it picked. The swap keeps the
 * overrides the copy has on layers the new variant names alike, as pen.dev carries them over;
 * the override's own apply on top.
 */
function switchedVariant(
  build: Build,
  target: SceneNode,
  override: PenOverride
): PenOverride | undefined {
  const ref = target.type === 'INSTANCE' ? sourceRef(build, target) : undefined
  const set = typeof ref?.ref === 'string' ? build.components.get(ref.ref) : undefined
  if (!ref || set?.type !== 'variants') return undefined
  const { id: _id, descendants: _descendants, ...own } = ref
  return { ...own, ...override, type: 'ref' }
}

/**
 * Gives an instance's copies their overrides. A key with a `type` replaces the layer, and one
 * with a `variant` switches the instance it names to that variant.
 */
function applyDescendants(
  build: Build,
  instance: SceneNode,
  descendants: PenNode['descendants'],
  populate: Populate
): void {
  for (const [path, override] of Object.entries(descendants ?? {})) {
    const target = resolvePath(build, instance, path)
    if (!target) continue
    const switched = override.variant && !override.type && switchedVariant(build, target, override)
    if (override.type) replaceLayer(build, target, override, populate)
    else if (switched) replaceLayer(build, target, switched, populate)
    else overrideLayer(build, target, override)
  }
}

/**
 * Themes descendant overrides set on copies inside `instance`, by that copy. A copy is read
 * before those overrides apply, so a theme one of them sets has to be on the copy already or the
 * layers under it are read in the theme from before the override.
 */
function descendantThemes(
  build: Build,
  instance: SceneNode,
  descendants: PenNode['descendants']
): Map<string, Theme> | undefined {
  if (!descendants) return undefined
  let themes: Map<string, Theme> | undefined
  for (const [path, override] of Object.entries(descendants)) {
    // A replacement is built in the override's theme; only an existing subtree needs it early.
    if (!override.theme || override.type || override.children) continue
    const target = resolvePath(build, instance, path)
    if (!target) continue
    themes ??= new Map()
    // Two paths can name one copy; their themes merge, as applying both overrides does.
    themes.set(target.id, mergeTheme(themes.get(target.id), override.theme))
  }
  return themes
}

/**
 * Gives each copy inside `root` the pen.dev fields and placement of the layer it copies.
 * A copy is cloned from its source as that source was read, which may be outside the theme of
 * the screen this instance is placed in, so a copy in another theme is read again there.
 * `themes` merges a descendant override's theme over the copy it names, so the layers under that
 * copy are read in the theme the override leaves.
 */
function inheritCopyFields(
  build: Build,
  root: SceneNode,
  themes?: ReadonlyMap<string, Theme>
): void {
  const { graph, effective, placements } = build
  const copies = graph.getChildren(root.id)
  for (const copy of copies) {
    const source = instanceLayerSource(graph, copy)?.id
    const fields = source ? effective.get(source) : undefined
    const theme = themes?.get(copy.id)
    const pen = fields && theme ? { ...fields, theme: mergeTheme(fields.theme, theme) } : fields
    if (pen) effective.set(copy.id, pen)
    const placement = source ? placements.get(source) : undefined
    if (placement) placements.set(copy.id, placement)
    if (source && build.groupIds.has(source)) build.groupIds.add(copy.id)
    if (source && build.aroundIds.has(source)) build.aroundIds.add(copy.id)
    if (pen && source && !isEqual(themesThrough(build, copy.id), themesThrough(build, source))) {
      const before = snapshotFields(copy)
      inLayerThemes(build, copy, pen.theme, () => applyPenProperties(copy, pen, build))
      recordThemeResolvedFields(graph, copy, before)
    }
    for (const child of graph.getChildren(copy.id)) copies.push(child)
  }
}

/**
 * Makes a component of a filled instance that pen.dev marks reusable, a component that is itself
 * a `ref`, so its uses are instances of it, as Figma makes a component from an instance.
 */
function makeComponent(build: Build, id: string): void {
  const instance = build.graph.getNode(id)
  if (!instance) return
  detachTracked(build, instance)
  build.graph.updateNode(instance.id, { type: 'COMPONENT' })
}

/**
 * Fills each instance with copies of its component's layers, then applies its overrides. An
 * instance inside a component is filled first, so the copies made of it carry its layers and
 * overrides; a copy keeps its source's pen.dev fields and placement.
 */
export function populateInstances(build: Build): void {
  const { graph, instances } = build
  const done = new Set<string>()

  function populate(id: string): void {
    if (done.has(id)) return
    done.add(id)
    const instance = graph.getNode(id)
    const ref = instances.get(id)
    if (!instance?.componentId || !ref) return
    const component = graph.getNode(instance.componentId)
    if (!component) return
    // A component that is itself a `ref` is read as an instance and filled before its uses.
    populate(component.id)
    for (const nested of instances.keys()) {
      if (graph.isDescendant(nested, component.id)) populate(nested)
    }
    populateInstanceChildren(graph, instance.id, component.id)
    recordOwnFields(graph, instance, ref)
    inheritCopyFields(build, instance, descendantThemes(build, instance, ref.descendants))
    applyDescendants(build, instance, ref.descendants, populate)
    // pen.dev draws a ref's own children in place of its component's, whether or not the
    // component declares a `slot`; like an override's children, they detach the instance.
    if (ref.children) overrideLayer(build, instance, { children: ref.children })
    // Before anything copies this instance, so the copies are of what it became.
    detachReplacingInstances(build)
    if (ref.reusable) makeComponent(build, instance.id)
  }

  // A replacement may hold instances of its own, which join the map as they are read.
  for (const id of instances.keys()) populate(id)
}
