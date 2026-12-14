import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { NodeType, SceneNode } from '@open-pencil/scene-graph'

import { circleOutline } from '../circle'
import type { PixsoResources } from '../fields'
import { fixedLeaf } from '../fixed-leaf'
import { nestedText, type NestedText } from '../nested-text'
import { stretchChild } from '../stretch'
import { guid, list, record, string, type PixsoLayer as Layer } from '../wire'

export const layerTypes: ReadonlyMap<string, NodeType> = new Map([
  ['FRAME', 'FRAME'],
  ['GROUP', 'GROUP'],
  ['SECTION', 'SECTION'],
  ['RECTANGLE', 'RECTANGLE'],
  ['ROUNDED_RECTANGLE', 'ROUNDED_RECTANGLE'],
  ['TEXT', 'TEXT'],
  ['VECTOR', 'VECTOR'],
  ['ELLIPSE', 'ELLIPSE'],
  ['LINE', 'LINE'],
  ['BOOLEAN_OPERATION', 'BOOLEAN_OPERATION'],
  ['SYMBOL', 'COMPONENT'],
  ['INSTANCE', 'INSTANCE']
])

export interface InstanceLink {
  master: string
  parametricCircles: number
  stretch?: NonNullable<ReturnType<typeof stretchChild>>
  nested?: NestedText
  leaf?: true
  edits: Map<string, Partial<SceneNode>>
}

function singleAddress(row: RuntimeMessage | undefined) {
  const path = list(record(row?.guidPath)?.guids)
  return path.length === 1 ? guid(path[0]) : undefined
}

// A saved path can be just an address or repeat the exact geometry of a direct
// child. Never treat an authored claim, an unknown field or a foreign path as inert.
function repeatsChild(
  row: RuntimeValue,
  master: string | undefined,
  layers: ReadonlyMap<string, Layer>
) {
  const cache = record(row)
  const id = singleAddress(cache)
  if (!cache || !master || !id) return false
  const child = layers.get(id)
  if (child?.parent !== master) return false
  return Object.entries(cache).every(
    ([key, value]) =>
      key === 'guidPath' ||
      ((key === 'size' ||
        key === 'transform' ||
        key === 'fillGeometry' ||
        key === 'strokeGeometry') &&
        isEqual(value, child.raw[key]))
  )
}

export function hasOverrides(raw: RuntimeMessage, acceptsCache?: (row: RuntimeValue) => boolean) {
  const symbol = record(raw.symbolData)
  return (
    (symbol?.uniformScaleFactor ?? 1) !== 1 ||
    (!acceptsCache && list(symbol?.symbolOverrides).length > 0) ||
    list(raw.componentPropAssignments).length > 0 ||
    list(raw.componentPropAssignment).length > 0 ||
    list(raw.componentPropRef).length > 0 ||
    Object.hasOwn(raw, 'overriddenSymbolID') ||
    list(raw.derivedSymbolData).some((row) => !acceptsCache?.(row))
  )
}

// Only direct, literal claims survive this fast path. Reject the entire link
// before cloning if any sibling claim needs contextual occurrence evaluation.
function literalEdit(layer: Layer, row: RuntimeMessage): Partial<SceneNode> | undefined {
  const edit: Partial<SceneNode> = {}
  for (const [field, value] of Object.entries(row)) {
    if (field === 'guidPath') continue
    if ((field === 'locked' || field === 'visible') && typeof value === 'boolean')
      edit[field] = value
    else if (field === 'opacity' && typeof value === 'number' && value >= 0 && value <= 1)
      edit.opacity = value
    else if (field === 'name' && typeof value === 'string') edit.name = value
    else if (field === 'textData' && layer.kind === 'TEXT') {
      const data = record(value)
      const base = record(layer.raw.textData)
      if (
        !data ||
        typeof data.characters !== 'string' ||
        Object.keys(data).length !== 1 ||
        (base && Object.keys(base).some((key) => key !== 'characters'))
      )
        return undefined
      edit.text = data.characters
    } else return undefined
  }
  return edit
}

// Restrict this class to a root claim that exactly repeats the already read placement.
// A child with similar fields is not a placement of this root.
function mirroredPlacement(placed: RuntimeMessage, row: RuntimeMessage) {
  if (row.autoLayoutAbsolutePos !== true || placed.autoLayoutAbsolutePos !== true) return undefined
  const edit: Partial<SceneNode> = { layoutPositioning: 'ABSOLUTE' }
  for (const [field, value] of Object.entries(row)) {
    if (field === 'guidPath' || field === 'autoLayoutAbsolutePos') continue
    if (!Object.hasOwn(placed, field) || placed[field] !== value) return undefined
    if (field === 'name' && typeof value === 'string') edit.name = value
    else if (field === 'stackChildPrimarySizing' && value === 'FIXED') edit.layoutGrow = 0
    else return undefined
  }
  return edit
}

export function instanceTarget(
  layer: Layer,
  children: ReadonlyMap<string, Layer[]>,
  layers: ReadonlyMap<string, Layer>,
  resources: PixsoResources
): InstanceLink | undefined {
  if (layer.kind !== 'INSTANCE' || children.get(layer.id)?.length) return undefined
  const symbol = record(layer.raw.symbolData)
  const master = guid(symbol?.symbolID)
  if (!master) return undefined
  const base = layers.get(master)
  if (
    !children.get(master)?.length &&
    !hasOverrides(layer.raw, () => false) &&
    base &&
    !hasOverrides(base.raw) &&
    fixedLeaf(layer.raw, base.raw, resources.blobs)
  )
    return { master, leaf: true, parametricCircles: 0, edits: new Map() }
  if (layer.raw.stackMode === 'VERTICAL') {
    const nested = nestedTarget(layer, base, master, layers, children)
    if (nested) return nested
    const stretch = verifiedStretch(layer.raw, base, layers, children, resources.blobs)
    if (stretch) return { master, stretch, edits: new Map(), parametricCircles: 0 }
  }
  const parametricCircles = countVerifiedOutlines(layer.raw, master, layers, resources.blobs)
  if (parametricCircles === undefined) return undefined
  const edits = literalEdits(layer.raw, symbol, master, layers)
  return edits ? { master, edits, parametricCircles } : undefined
}

function nestedTarget(
  layer: Layer,
  base: Layer | undefined,
  master: string,
  layers: ReadonlyMap<string, Layer>,
  children: ReadonlyMap<string, Layer[]>
): InstanceLink | undefined {
  if (list(layer.raw.componentPropRef).length !== 1) return undefined
  const nested = nestedText(layer, base, layers, children)
  const textSource = nested && layers.get(nested.text.source)
  const name = string(layer.raw.name)
  if (
    !nested ||
    !textSource ||
    !name ||
    !base ||
    hasOverrides(base.raw) ||
    hasOverrides({ ...layer.raw, componentPropRef: [] }, () => true) ||
    hasOverrides({ ...textSource.raw, componentPropRef: [] })
  )
    return undefined
  const edit: Partial<SceneNode> = { name }
  if (nested.opacity !== undefined) edit.opacity = nested.opacity
  return { master, nested, edits: new Map([[master, edit]]), parametricCircles: 0 }
}

function verifiedStretch(
  raw: RuntimeMessage,
  base: Layer | undefined,
  layers: ReadonlyMap<string, Layer>,
  children: ReadonlyMap<string, Layer[]>,
  blobs: readonly RuntimeValue[]
) {
  if (hasOverrides(raw, () => true) || !base || hasOverrides(base.raw)) return undefined
  const stretch = stretchChild(raw, base, children, blobs)
  const target = stretch && layers.get(stretch.id)
  return stretch && target && !hasOverrides(target.raw) ? stretch : undefined
}

function countVerifiedOutlines(
  raw: RuntimeMessage,
  master: string,
  layers: ReadonlyMap<string, Layer>,
  blobs: readonly RuntimeValue[]
) {
  let parametricCircles = 0
  const seen = new Set<string>()
  if (
    hasOverrides(raw, (value) => {
      const row = record(value),
        id = singleAddress(row)
      if (!row || !id || seen.has(id)) return false
      seen.add(id)
      if (repeatsChild(row, master, layers)) return true
      const child = layers.get(id)
      if (!child || child.parent !== master) return false
      const outline = circleOutline(child.raw, row, blobs)
      if (!outline) return false
      parametricCircles++
      return true
    })
  )
    return undefined
  return parametricCircles
}

function literalEdits(
  raw: RuntimeMessage,
  symbol: RuntimeMessage | undefined,
  master: string,
  layers: ReadonlyMap<string, Layer>
) {
  const edits = new Map<string, Partial<SceneNode>>()
  for (const value of list(symbol?.symbolOverrides)) {
    const row = record(value)
    const id = singleAddress(row)
    if (!row || !id) return undefined
    const child = layers.get(id)
    if (!child || !layerTypes.has(child.kind) || (id !== master && child.parent !== master))
      return undefined
    const placement = id === master ? mirroredPlacement(raw, row) : undefined
    const edit = placement ?? literalEdit(child, row)
    if (!edit || (id === master && !placement && !isEqual(edit, { name: raw.name })))
      return undefined
    edits.set(id, { ...edits.get(id), ...edit })
  }
  return edits
}

export function layerType(layer: Layer, target: InstanceLink | undefined): NodeType {
  if (layer.kind === 'FRAME' && layer.raw.isStateGroup === true) return 'COMPONENT_SET'
  // Binding on an INSTANCE is an editor override. For nested properties prove
  // the placement's bindings match its master before making it an instance.
  if (layer.kind === 'INSTANCE' && (!target || target.nested || target.leaf)) return 'FRAME'
  return layerTypes.get(layer.kind) ?? 'FRAME'
}
