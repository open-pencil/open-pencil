import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { guid, list, record, type PixsoLayer as Layer } from './wire'

type Layers = ReadonlyMap<string, Layer>
interface Use {
  owner: string
  path: string
}
type Uses = ReadonlyMap<string, readonly Use[]>
interface SlotWitness {
  parent: string
  consumer: string
}
const valuePath = 'componentPropAssignment[].value.guidValue'
const mirrorPath = 'componentPropAssignment[].varValue.value.symbolIdValue.guid'
const nestedPath = 'symbolData.symbolOverrides[].'
const cachePath = 'derivedSymbolData[].guidPath.guids[]'
const maxUses = 128

/** Index actual GUID uses, not matching names or only the fields we know how to replay. */
export function indexTemplateUses(layers: Layers, items: ReadonlySet<string>): Uses {
  const uses = new Map<string, Use[]>()
  const scan = (value: RuntimeValue, owner: string, path: string): void => {
    if (Array.isArray(value)) {
      for (const child of value) scan(child, owner, path + '[]')
      return
    }
    const entry = record(value)
    if (!entry) return
    const id = guid(entry)
    if (id && (layers.get(id)?.kind === 'SYMBOL' || items.has(id))) {
      let rows = uses.get(id)
      if (!rows) uses.set(id, (rows = []))
      // A saturated list fails every bounded proof; count from the archive only once.
      if (rows.length <= maxUses) rows.push({ owner, path })
    }
    for (const [key, child] of Object.entries(entry)) scan(child, owner, `${path}.${key}`)
  }
  for (const { id, raw } of layers.values())
    for (const [key, child] of Object.entries(raw)) {
      if (key !== 'guid' && key !== 'parentIndex') scan(child, id, key)
    }
  return uses
}

const main = (layers: Layers, node: Layer) =>
  layers.get(guid(record(node.raw.symbolData)?.symbolID) ?? '')
const idsOf = (row: RuntimeMessage) => list(record(row.guidPath)?.guids).map(guid)

function within(layers: Layers, layer: Layer, ancestor: Layer): boolean {
  const visited = new Set([layer.id])
  let parent = layers.get(layer.parent ?? '')
  while (parent) {
    if (parent.id === ancestor.id) return true
    if (parent.kind !== 'FRAME' || visited.has(parent.id)) return false
    visited.add(parent.id)
    parent = layers.get(parent.parent ?? '')
  }
  return false
}

function assignmentOf(rows: RuntimeValue[], root: string): RuntimeMessage | undefined {
  const decoded = rows.map(record)
  const matches = decoded.filter((row) => guid(record(row?.value)?.guidValue) === root)
  if (matches.length !== 1) return
  const claim = matches[0]
  const definition = guid(claim?.defID)
  if (!definition || decoded.filter((row) => guid(row?.defID) === definition).length !== 1) return
  const variable = record(claim?.varValue)
  const value = record(record(variable?.value)?.symbolIdValue)
  if (
    claim &&
    variable?.dataType === 'SYMBOL_ID' &&
    variable.resolvedDataType === 'SYMBOL_ID' &&
    guid(value?.guid) === root &&
    Object.keys(value ?? {}).length === 1 &&
    Object.keys(record(variable.value) ?? {}).length === 1 &&
    Object.keys(variable).every((key) => ['value', 'dataType', 'resolvedDataType'].includes(key)) &&
    Object.keys(record(claim.value) ?? {}).length === 1 &&
    Object.keys(claim).every((key) => ['defID', 'value', 'varValue'].includes(key))
  )
    return claim
}

function detachedScope(layers: Layers, uses: Uses, consumer: Layer): boolean {
  const seen = new Set([consumer.id])
  for (
    let parent = layers.get(consumer.parent ?? '');
    parent;
    parent = layers.get(parent.parent ?? '')
  ) {
    if (
      seen.has(parent.id) ||
      parent.kind === 'INSTANCE' ||
      (parent.kind === 'SYMBOL' && uses.has(parent.id))
    )
      return false
    if (parent.kind === 'CANVAS') return true
    seen.add(parent.id)
  }
  return false
}

const rootAppearance = new Set([
  'guidPath',
  'name',
  'size',
  'fillPaints',
  'strokePaints',
  'borderStrokeWeightsIndependent',
  'borderTopWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'borderRightWeight',
  'variableConsumptionMap'
])
const borderBindings = new Set([
  'BORDER_TOP_WEIGHT',
  'BORDER_BOTTOM_WEIGHT',
  'BORDER_LEFT_WEIGHT',
  'BORDER_RIGHT_WEIGHT'
])
function isRootAppearance(row: RuntimeMessage): boolean {
  if (Object.keys(row).some((key) => !rootAppearance.has(key))) return false
  if (row.variableConsumptionMap === undefined) return true
  const map = record(row.variableConsumptionMap)
  if (!map || !Array.isArray(map.entries) || Object.keys(map).length !== 1) return false
  return map.entries.every((value) => {
    const entry = record(value)
    return (
      !!entry &&
      Object.keys(entry).length === 1 &&
      typeof entry.variableField === 'string' &&
      borderBindings.has(entry.variableField)
    )
  })
}

/** A bounded exception for a symbol used solely as one expanded swap-property value. */
export function slotWitness(
  layers: Layers,
  uses: Uses,
  root: Layer,
  item: Layer
): SlotWitness | undefined {
  if (
    root.kind !== 'SYMBOL' ||
    item.kind !== 'INSTANCE' ||
    layers.get(root.parent ?? '')?.kind !== 'CANVAS'
  )
    return
  if (!within(layers, item, root)) return
  const usesOfMaster = uses.get(root.id)
  const usesOfItem = uses.get(item.id)
  if (usesOfMaster?.length !== 2 || !usesOfItem?.length || usesOfItem.length > maxUses) return
  const consumerId = usesOfMaster[0].owner
  const consumer = layers.get(consumerId)
  if (
    consumer?.kind !== 'INSTANCE' ||
    usesOfMaster.some((ref) => ref.owner !== consumerId) ||
    usesOfItem.some((ref) => ref.owner !== consumerId || ref.path !== cachePath)
  )
    return
  const pathsFromMaster = new Set(usesOfMaster.map((ref) => ref.path))
  const direct = pathsFromMaster.has(valuePath) && pathsFromMaster.has(mirrorPath)
  const indirect =
    pathsFromMaster.has(nestedPath + valuePath) && pathsFromMaster.has(nestedPath + mirrorPath)
  if ((!direct && !indirect) || !detachedScope(layers, uses, consumer)) return
  const consumerMaster = main(layers, consumer)
  if (consumerMaster?.kind !== 'SYMBOL') return
  let propertyOwner = consumerMaster
  let claim: RuntimeMessage | undefined
  let owningOverride: RuntimeMessage | undefined
  const overrides = list(record(consumer.raw.symbolData)?.symbolOverrides).map(record)
  const prefix: string[] = []
  if (direct) {
    claim = assignmentOf(list(consumer.raw.componentPropAssignment), root.id)
  } else {
    const candidates = overrides.flatMap((row) => {
      const assignment = row && assignmentOf(list(row.componentPropAssignment), root.id)
      return row && assignment ? [{ row, assignment }] : []
    })
    if (candidates.length !== 1) return
    const [{ row, assignment }] = candidates
    if (Object.keys(row).some((key) => key !== 'guidPath' && key !== 'componentPropAssignment'))
      return
    owningOverride = row
    const path = idsOf(row)
    if (path.length !== 1 || !path[0]) return
    const placement = layers.get(path[0])
    if (placement?.kind !== 'INSTANCE' || !within(layers, placement, consumerMaster)) return
    const source = main(layers, placement)
    if (source?.kind !== 'SYMBOL') return
    propertyOwner = source
    claim = assignment
    prefix.push(path[0])
  }
  const propId = guid(claim?.defID)
  if (!propId) return
  const definitions = list(propertyOwner.raw.componentPropDef)
    .map(record)
    .filter((d) => guid(d?.id) === propId)
  if (
    definitions.length !== 1 ||
    definitions[0]?.type !== 'INSTANCE_SWAP' ||
    definitions[0]?.isDeleted
  )
    return
  const paths = list(consumer.raw.derivedSymbolData)
    .map(record)
    .flatMap((row) => (row ? [idsOf(row)] : []))
    .filter((path) => path.includes(item.id))
  if (paths.length !== usesOfItem.length) return
  let slotId: string | undefined
  const unique = new Set<string>()
  for (const path of paths) {
    if (
      path.some((id) => id === undefined) ||
      prefix.some((id, i) => path[i] !== id) ||
      path[prefix.length + 1] !== item.id
    )
      return
    const owner = path[prefix.length]
    if (!owner || (slotId && slotId !== owner)) return
    slotId = owner
    const address = path.join('/')
    if (unique.has(address)) return
    unique.add(address)
  }
  if (!slotId || !unique.has([...prefix, slotId, item.id].join('/'))) return
  const slotPath = [...prefix, slotId]
  for (const row of overrides) {
    if (!row) return
    if (row === owningOverride) continue
    const path = idsOf(row)
    if (path[0] === consumerMaster.id) {
      path.shift()
      if (!path.length && isRootAppearance(row)) continue
    }
    // Any other authored edit on the route could change which swap is actually displayed.
    if (path.some((id) => id === undefined) || path.every((id, i) => id === slotPath[i])) return
  }
  const slot = layers.get(slotId)
  if (slot?.kind !== 'INSTANCE' || !within(layers, slot, propertyOwner)) return
  const refs = list(slot.raw.componentPropRef).map(record)
  if (
    refs.length !== 1 ||
    refs[0]?.isDeleted ||
    refs[0]?.zombieFallbackName ||
    refs[0]?.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID' ||
    guid(refs[0]?.defID) !== propId
  )
    return
  return { parent: root.id, consumer: consumerId }
}

/** Check after all non-recovery links have been installed. A live occurrence is not isolated. */
export function isolatedConsumer(graph: SceneGraph, id: string): boolean {
  const node = graph.getNode(id)
  return (
    node?.type === 'FRAME' &&
    node.componentId === null &&
    node.childIds.length > 0 &&
    !graph.closest(id, (n) => n.type === 'INSTANCE')
  )
}
