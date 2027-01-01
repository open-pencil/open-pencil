import type { DerivedSymbolOverride } from '#fig/instance-overrides/types'
import { isEqual } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TEXT_SHAPING_FIELDS } from '@open-pencil/scene-graph/fields'
import {
  getLayerOverride,
  instanceLayerId,
  instanceLayerSource,
  instanceScope,
  parseInstanceLayerId,
  pathStartsWith
} from '@open-pencil/scene-graph/instances'
import {
  forEachInstanceOverride,
  type InstanceOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'

import { toKiwiWindingRule } from '../vector/geometry'

type ResolveGuid = (id: string) => GUID | undefined

type DerivedGeometry = Pick<
  DerivedSymbolOverride,
  'size' | 'transform' | 'fillGeometry' | 'strokeGeometry'
>

type Outlines = Pick<DerivedSymbolOverride, 'fillGeometry' | 'strokeGeometry'>

/**
 * The occurrence's own outlines, as Figma saves them in derived data: a layer an instance
 * resizes or strokes differently draws these, not its component's. A reader that finds none
 * falls back to the component layer's outlines, so an outline an edit cleared is written as an
 * empty list, and one neither layer has is `undefined`, which drops an outline retained from the
 * opened file.
 */
export function derivedOutlines(
  graph: SceneGraph,
  node: SceneNode,
  addBlob: (bytes: Uint8Array) => number
): Outlines {
  const source = instanceLayerSource(graph, node)
  const outline = (field: keyof Outlines) => {
    if (node[field].length > 0)
      return node[field].map((path) => ({
        windingRule: toKiwiWindingRule(path.windingRule),
        commandsBlob: addBlob(path.commandsBlob)
      }))
    return source?.[field].length ? [] : undefined
  }
  return { fillGeometry: outline('fillGeometry'), strokeGeometry: outline('strokeGeometry') }
}

/**
 * The layer path of `target` inside `instance`, which a nested copy shares with the outermost
 * instance that names its layers. Layers that are not the instance's copies have none.
 */
function pathInInstance(instance: SceneNode, target: SceneNode): readonly string[] | undefined {
  const address = parseInstanceLayerId(target.id)
  const scope = instanceScope(instance)
  if (address?.owner !== scope.owner || address.path.length <= scope.prefix.length) return undefined
  if (!pathStartsWith(address.path, scope.prefix)) return undefined
  return address.path.slice(scope.prefix.length)
}

/**
 * The `guidPath` addressing `target` from `instance`: the instance's component for the instance
 * itself, the component layers a copy's id names below it otherwise. Layers that are not its
 * copies, such as slot content it holds, have none.
 */
export function instanceExportAddress(
  instance: SceneNode,
  target: SceneNode,
  resolveGuid: ResolveGuid
): GUID[] | undefined {
  if (target.id === instance.id) {
    const guid = instance.componentId ? resolveGuid(instance.componentId) : undefined
    return guid ? [guid] : undefined
  }
  const segments = pathInInstance(instance, target)
  if (!segments) return undefined
  const path: GUID[] = []
  for (const segment of segments) {
    const guid = resolveGuid(segment)
    if (!guid) return undefined
    path.push(guid)
  }
  return path
}

/**
 * Whether `target` is content of a slot an instance at or inside `instance` owns. Such content is
 * written as records of its own, so the instance claims nothing for it.
 */
function inOwnedSlot(graph: SceneGraph, instance: SceneNode, target: SceneNode): boolean {
  if (!target.parentId) return false
  const found = graph.closest(
    target.parentId,
    (ancestor) => ancestor.id === instance.id || ownsSlotContent(graph, ancestor)
  )
  return !!found && found.id !== instance.id
}

/**
 * Every override `instance` declares, with the layer it applies to. An instance whose layers
 * are named after an outer one, such as one in slot content it owns, takes what that one
 * recorded below it.
 */
export function forEachExportedOverride(
  graph: SceneGraph,
  instance: SceneNode,
  callback: (target: SceneNode, field: InstanceOverrideField, value: unknown) => void
): void {
  const scope = instanceScope(instance)
  const owner = graph.getNode(scope.owner)
  if (!owner) return
  forEachInstanceOverride(owner.instanceOverrides, (path, field, value) => {
    if (!pathStartsWith(path, scope.prefix)) return
    const target =
      path.length === scope.prefix.length
        ? instance
        : graph.getNode(instanceLayerId(scope.owner, path))
    // The instance's own claims are its own, wherever it sits; only layers inside it can be
    // content of a slot that it or an instance inside it owns.
    if (target && (target === instance || !inOwnedSlot(graph, instance, target)))
      callback(target, field, value)
  })
}

// Equal glyph positions can still belong to a different layout box or shaping override.
const GLYPH_SOURCE_FIELDS = [
  ...TEXT_SHAPING_FIELDS,
  'width',
  'height',
  'fontStyle',
  'textStyleId',
  'textAutoResize'
] as const

/**
 * Whether the file gives a copy the characters it shows: its source's, or ones an override, a
 * text property, or a variable sets. Glyphs for any others would draw over the component's text
 * once the file is reopened.
 */
function savesShownText(graph: SceneGraph, copy: SceneNode, source: SceneNode): boolean {
  return (
    copy.text === source.text ||
    getLayerOverride(graph, copy, 'text') === copy.text ||
    Object.hasOwn(copy.boundVariables, 'text') ||
    copy.componentPropertyReferences.some(({ field }) => field === 'TEXT')
  )
}

/** Whether a copy's glyphs differ from the ones a reader gives it from its component's layer. */
function drawsOwnGlyphs(graph: SceneGraph, copy: SceneNode): boolean {
  if (!copy.derivedTextGlyphs?.length) return false
  const source = instanceLayerSource(graph, copy)
  if (!source) return true
  if (!savesShownText(graph, copy, source)) return false
  return (
    GLYPH_SOURCE_FIELDS.some((field) => !isEqual(copy[field], source[field])) ||
    !isEqual(copy.derivedTextGlyphs, source.derivedTextGlyphs)
  )
}

/** Derived geometry is a snapshot, not an authored size or position claim. */
export function snapshotInstanceGeometry(
  graph: SceneGraph,
  owner: SceneNode,
  resolveGuid: ResolveGuid,
  retained: DerivedSymbolOverride[],
  geometry: (node: SceneNode) => DerivedGeometry,
  savedText?: (node: SceneNode) => DerivedSymbolOverride['derivedTextData']
): DerivedSymbolOverride[] {
  const key = (path: GUID[]) => path.map((guid) => `${guid.sessionID}:${guid.localID}`).join('/')
  const entries = new Map<string, DerivedSymbolOverride>()
  const unaddressed: DerivedSymbolOverride[] = []
  for (const entry of retained) {
    if (!entry.guidPath?.guids?.length) {
      unaddressed.push(entry)
      continue
    }
    const id = key(entry.guidPath.guids)
    entries.set(id, { ...entries.get(id), ...entry })
  }
  const visit = (node: SceneNode): void => {
    // Slot content the instance owns is written as its own records, not as derived data.
    if (node.id !== owner.id && ownsSlotContent(graph, node)) return
    for (const child of graph.getChildren(node.id)) {
      if (!pathInInstance(owner, child)) continue
      const path = instanceExportAddress(owner, child, resolveGuid)
      if (!path)
        throw new Error(`Missing instance geometry address for ${child.id} under ${owner.id}`)
      const id = key(path)
      const entry = { ...entries.get(id), guidPath: { guids: path }, ...geometry(child) }
      if (entry.fillGeometry === undefined) delete entry.fillGeometry
      if (entry.strokeGeometry === undefined) delete entry.strokeGeometry
      if (child.type === 'TEXT') {
        // An edit clears the glyphs. Even identical characters can wrap differently
        // in the instance, so only inherit a matching layout from the component.
        if (child.derivedTextGlyphs === null) delete entry.derivedTextData
        else if (savedText && !entry.derivedTextData && drawsOwnGlyphs(graph, child))
          entry.derivedTextData = savedText(child)
      }
      entries.set(id, entry)
      visit(child)
    }
  }
  visit(owner)
  return [...unaddressed, ...entries.values()]
}
