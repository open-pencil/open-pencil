// Rebuild only proven style-only paint snapshots from the projected records.
import { isDeepStrictEqual as same } from 'node:util'

import { guidToString } from '@open-pencil/kiwi/fig/guid'

const id = (guid) => guid && guidToString(guid)

function hasModeOverride(node, records) {
  const seen = new Set()
  for (let layer = node; layer;) {
    if (seen.has(layer) || layer.variableModeBySetMap?.entries?.length) return true
    seen.add(layer)
    const parent = id(layer.parentIndex?.guid)
    if (!parent) return true
    if (parent === '0:0') return false
    layer = records.get(parent)
    if (!layer) return true
  }
  return false
}

export function styleOnlyRootPaint(node, records) {
  if (node.type !== 'INSTANCE' || node.fillPaints !== undefined || !node.inheritFillStyleID) return
  const masterId = id(node.symbolData?.symbolID)
  const master = records.get(masterId)
  if (master?.type !== 'SYMBOL' || !same(master.inheritFillStyleID, node.inheritFillStyleID)) return
  const style = records.get(id(node.inheritFillStyleID))
  if (
    style?.styleType !== 'FILL' ||
    style.isSoftDeleted ||
    ['DELETED', 'REMOVED'].includes(style.phase) ||
    style.variableConsumptionMap
  )
    return
  const [paint] = style.fillPaints ?? []
  if (
    style.fillPaints?.length !== 1 ||
    paint?.type !== 'SOLID' ||
    !same(master.fillPaints, style.fillPaints)
  )
    return
  const rootClaims = node.symbolData.symbolOverrides?.filter(
    (claim) => claim.guidPath?.guids?.length === 1 && id(claim.guidPath.guids[0]) === masterId
  )
  const root = rootClaims?.[0]
  if (
    rootClaims?.length !== 1 ||
    !same(root.fillPaints, []) ||
    !same(root.inheritFillStyleID, node.inheritFillStyleID)
  )
    return
  // Do not copy a resolved color when the placement can use different bindings or modes.
  if (
    [node, master, root].some(
      (layer) =>
        layer.variableConsumptionMap?.entries?.length || layer.variableModeBySetMap?.entries?.length
    )
  )
    return
  if (hasModeOverride(node, records) || hasModeOverride(master, records)) return
  return structuredClone(style.fillPaints)
}

export function fillStyleOnlyRootSnapshots(nodes) {
  const indexed = new Map(nodes.map((node) => [id(node.guid), node]))
  return nodes.flatMap((node) => {
    const paints = styleOnlyRootPaint(node, indexed)
    if (!paints) return []
    node.fillPaints = paints
    return [id(node.guid)]
  })
}
