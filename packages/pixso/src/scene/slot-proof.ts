import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { fieldValue, guid, list, record, type PixsoLayer as Layer } from './wire'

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
  if (matches.length !== 1) return undefined
  const claim = matches[0]
  const definition = guid(claim?.defID)
  if (!definition || decoded.filter((row) => guid(row?.defID) === definition).length !== 1)
    return undefined
  if (
    claim &&
    mirrorsAssignment(claim.varValue, root) &&
    Object.keys(record(claim.value) ?? {}).length === 1 &&
    Object.keys(claim).every((key) => ['defID', 'value', 'varValue'].includes(key))
  )
    return claim
  return undefined
}

function mirrorsAssignment(raw: RuntimeValue | undefined, root: string) {
  const variable = record(raw)
  const wrapper = record(variable?.value)
  const value = record(wrapper?.symbolIdValue)
  return (
    variable?.dataType === 'SYMBOL_ID' &&
    variable.resolvedDataType === 'SYMBOL_ID' &&
    guid(value?.guid) === root &&
    Object.keys(value ?? {}).length === 1 &&
    Object.keys(wrapper ?? {}).length === 1 &&
    Object.keys(variable).every((key) => ['value', 'dataType', 'resolvedDataType'].includes(key))
  )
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
  const consumption = fieldValue(row, 'variableConsumptionMap')
  if (consumption === undefined) return true
  const map = record(consumption)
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

function findDetachedConsumer(layers: Layers, uses: Uses, rootId: string, itemId: string) {
  const usesOfMaster = uses.get(rootId)
  const usesOfItem = uses.get(itemId)
  if (usesOfMaster?.length !== 2 || !usesOfItem?.length || usesOfItem.length > maxUses)
    return undefined
  const consumerId = usesOfMaster[0].owner
  const consumer = layers.get(consumerId)
  if (
    consumer?.kind !== 'INSTANCE' ||
    usesOfMaster.some((ref) => ref.owner !== consumerId) ||
    usesOfItem.some((ref) => ref.owner !== consumerId || ref.path !== cachePath)
  )
    return undefined
  const pathsFromMaster = new Set(usesOfMaster.map((ref) => ref.path))
  const direct = pathsFromMaster.has(valuePath) && pathsFromMaster.has(mirrorPath)
  const indirect =
    pathsFromMaster.has(nestedPath + valuePath) && pathsFromMaster.has(nestedPath + mirrorPath)
  if ((!direct && !indirect) || !detachedScope(layers, uses, consumer)) return undefined
  return { consumer, consumerId, direct, itemUses: usesOfItem.length }
}

type Overrides = readonly (RuntimeMessage | undefined)[]

function findNestedAssignment(
  layers: Layers,
  consumerMaster: Layer,
  overrides: Overrides,
  rootId: string
) {
  const candidates = overrides.flatMap((row) => {
    const assignment = row && assignmentOf(list(row.componentPropAssignment), rootId)
    return row && assignment ? [{ row, assignment }] : []
  })
  if (candidates.length !== 1) return undefined
  const [{ row, assignment }] = candidates
  if (Object.keys(row).some((key) => key !== 'guidPath' && key !== 'componentPropAssignment'))
    return undefined
  const path = idsOf(row)
  if (path.length !== 1 || !path[0]) return undefined
  const placement = layers.get(path[0])
  if (placement?.kind !== 'INSTANCE' || !within(layers, placement, consumerMaster)) return undefined
  const source = main(layers, placement)
  if (source?.kind !== 'SYMBOL') return undefined
  return { owner: source, claim: assignment, prefix: [path[0]], owningOverride: row }
}

function swapPropertyId(owner: Layer, claim: RuntimeMessage | undefined) {
  const propId = guid(claim?.defID)
  if (!propId) return undefined
  const definitions = list(owner.raw.componentPropDef)
    .map(record)
    .filter((d) => guid(d?.id) === propId)
  if (
    definitions.length !== 1 ||
    definitions[0]?.type !== 'INSTANCE_SWAP' ||
    definitions[0]?.isDeleted
  )
    return undefined
  return propId
}

function findCachedSlot(
  consumer: Layer,
  itemId: string,
  itemUses: number,
  prefix: readonly string[]
) {
  const paths = list(consumer.raw.derivedSymbolData)
    .map(record)
    .flatMap((row) => (row ? [idsOf(row)] : []))
    .filter((path) => path.includes(itemId))
  if (paths.length !== itemUses) return undefined
  let slotId: string | undefined
  const unique = new Set<string>()
  for (const path of paths) {
    if (
      path.some((id) => id === undefined) ||
      prefix.some((id, i) => path[i] !== id) ||
      path[prefix.length + 1] !== itemId
    )
      return undefined
    const owner = path[prefix.length]
    if (!owner || (slotId && slotId !== owner)) return undefined
    slotId = owner
    const address = path.join('/')
    if (unique.has(address)) return undefined
    unique.add(address)
  }
  return slotId && unique.has([...prefix, slotId, itemId].join('/')) ? slotId : undefined
}

// Any other authored edit on the route could change which swap is actually displayed.
function hasUnchangedSlotRoute(
  overrides: Overrides,
  owningOverride: RuntimeMessage | undefined,
  consumerMasterId: string,
  slotPath: readonly string[]
) {
  for (const row of overrides) {
    if (!row) return false
    if (row === owningOverride) continue
    const path = idsOf(row)
    if (path[0] === consumerMasterId) {
      path.shift()
      if (!path.length && isRootAppearance(row)) continue
    }
    if (path.some((id) => id === undefined) || path.every((id, i) => id === slotPath[i]))
      return false
  }
  return true
}

function referencesSwapProperty(layers: Layers, slotId: string, owner: Layer, propId: string) {
  const slot = layers.get(slotId)
  if (slot?.kind !== 'INSTANCE' || !within(layers, slot, owner)) return false
  const refs = list(slot.raw.componentPropRef).map(record)
  return (
    refs.length === 1 &&
    !refs[0]?.isDeleted &&
    !refs[0]?.zombieFallbackName &&
    refs[0]?.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' &&
    guid(refs[0]?.defID) === propId
  )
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
    layers.get(root.parent ?? '')?.kind !== 'CANVAS' ||
    !within(layers, item, root)
  )
    return undefined
  const use = findDetachedConsumer(layers, uses, root.id, item.id)
  if (!use) return undefined
  const { consumer, consumerId, direct, itemUses } = use
  const consumerMaster = main(layers, consumer)
  if (consumerMaster?.kind !== 'SYMBOL') return undefined
  const overrides = list(record(consumer.raw.symbolData)?.symbolOverrides).map(record)
  const assignment = direct
    ? {
        owner: consumerMaster,
        claim: assignmentOf(list(consumer.raw.componentPropAssignment), root.id),
        prefix: [],
        owningOverride: undefined
      }
    : findNestedAssignment(layers, consumerMaster, overrides, root.id)
  if (!assignment) return undefined
  const { owner, claim, prefix, owningOverride } = assignment
  const propId = swapPropertyId(owner, claim)
  if (!propId) return undefined
  const slotId = findCachedSlot(consumer, item.id, itemUses, prefix)
  if (
    !slotId ||
    !hasUnchangedSlotRoute(overrides, owningOverride, consumerMaster.id, [...prefix, slotId])
  )
    return undefined
  if (!referencesSwapProperty(layers, slotId, owner, propId)) return undefined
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
