// Isolated writer experiment only. A fixed sequence of two optional icon wrappers
// surrounding a HUG text wrapper. No icon swaps; the two icon previews remain frames.
import type { SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { anchorLinks } from './anchor/index'
import { fixedControls } from './fixed-control'
import { declarations } from './hug-label/declarations'
import { provePlacement } from './hug-label/placement'
import { actual, noExtra, type Context, type Group } from './hug-label/wire'
import { labelledFields } from './labelled'
import { numericRows } from './numeric'
import { indexTemplateUses, isolatedConsumer, slotWitness } from './slot-proof'
import { tokenWitnesses } from './token-witness'
import { guid, list, record, type PixsoLayer as Layer } from './wire'

type SlotWitness = NonNullable<ReturnType<typeof slotWitness>>

function templateRoot(ctx: Context, layer: Layer): Layer | undefined {
  const seen = new Set<string>()
  let owner = ctx.layers.get(layer.parent ?? '')
  while (owner && !seen.has(owner.id)) {
    if (owner.kind === 'SYMBOL') return owner
    if (owner.kind !== 'FRAME') return undefined
    seen.add(owner.id)
    owner = ctx.layers.get(owner.parent ?? '')
  }
  return undefined
}

function closedTemplate(
  ctx: Context,
  l: Layer,
  used: ReadonlyMap<string, unknown>,
  witness?: SlotWitness
) {
  let owner = ctx.layers.get(l.parent ?? '')
  const seen = new Set<string>()
  while (owner) {
    if (
      seen.has(owner.id) ||
      (used.has(owner.id) && witness?.parent !== owner.id) ||
      !noExtra(owner) ||
      owner.raw.componentPropRef ||
      owner.raw.isStateGroup ||
      owner.raw.propsAreBubbled ||
      owner.raw.isExposedInstance
    )
      return false
    seen.add(owner.id)
    const parent = ctx.layers.get(owner.parent ?? '')
    if (owner.kind === 'SYMBOL')
      return parent?.kind === 'CANVAS' && actual(ctx, owner)?.type === 'COMPONENT'
    if (owner.kind !== 'FRAME') return false
    owner = parent
  }
  return false
}
type Candidate = { node: SceneNode; layer: Layer; count: number; template?: boolean }
function orderTemplates(ctx: Context, candidates: Candidate[], recoverSlots: boolean) {
  const templates = candidates.filter(({ template }) => template)
  const used = templates.length
    ? indexTemplateUses(ctx.layers, new Set(templates.map(({ layer }) => layer.id)))
    : new Map()
  const witnesses = new Map<string, SlotWitness>()
  const candidatesById = new Set(candidates.map(({ layer }) => layer.id))
  if (recoverSlots)
    for (const { layer, count } of templates) {
      // The existing ten-layer profile still proves all fields on the placed label and icons.
      if (count !== 10) continue
      const root = templateRoot(ctx, layer)
      const witness = root && slotWitness(ctx.layers, used, root, layer)
      if (witness && !candidatesById.has(witness.consumer)) witnesses.set(layer.id, witness)
    }
  const ordered = witnesses.size
    ? [...candidates].sort(
        (a, b) => Number(witnesses.has(a.layer.id)) - Number(witnesses.has(b.layer.id))
      )
    : candidates
  return { used, witnesses, ordered }
}
function scopedProofs(ctx: Context, candidates: Candidate[]) {
  const anchors = anchorLinks(ctx),
    controls = fixedControls(ctx),
    labelled = labelledFields(ctx),
    numeric = numericRows({
      ...ctx,
      witnessed: tokenWitnesses(
        ctx.graph,
        ctx.nodeIds,
        ctx.layers,
        new Set(candidates.map((x) => x.node.id))
      )
    })
  return { anchors, controls, labelled, numeric }
}
function selectScopedProof(
  proofs: ReturnType<typeof scopedProofs>,
  set: Layer,
  m: Layer,
  layer: Layer,
  node: SceneNode,
  count: number
) {
  const { anchors, controls, labelled, numeric } = proofs
  if (count === 9) return () => anchors(set, m, layer, node)
  if (count === 3) return () => numeric(set, m, layer, node)
  if (count === 23) return () => labelled(m, layer, node)
  if (count === 5 && list(layer.raw.componentPropAssignment).length === 1)
    return () => controls(set, m, layer, node)
  return undefined
}
function hugLabelInstaller(
  ctx: Context,
  groups: Map<string, Group | undefined>,
  installed: Set<Group>
) {
  return (set: Layer, m: Layer, layer: Layer, node: SceneNode, count: number) => {
    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const group = groups.get(set.id)
    if (!group) return false
    const planned = provePlacement(ctx, group, m, layer, node, count)
    if (!planned) return false
    const { edits, claims, label } = planned
    if (!installed.has(group)) {
      for (const [id, edit] of group.edits) ctx.graph.updateNode(id, edit)
      for (const id of group.restoredProperties ?? []) ctx.pendingProperties.delete(id)
      installed.add(group)
    }
    for (const [id, edit] of edits) ctx.graph.updateNode(id, edit)
    recordInstanceOverride(ctx.graph, node.id, claims.rootFields)
    if (claims.style) recordInstanceOverride(ctx.graph, label.id, claims.fontFields)
    return true
  }
}
export function attachHugLabels(
  ctx: Context,
  candidates: Candidate[],
  budget: number,
  recoverSlots: boolean
) {
  const proofs = scopedProofs(ctx, candidates)
  const groups = new Map<string, Group | undefined>(),
    installed = new Set<Group>(),
    linked = new Set<string>()
  const { used, witnesses, ordered } = orderTemplates(ctx, candidates, recoverSlots)
  const installGroup = hugLabelInstaller(ctx, groups, installed)
  for (const { node, layer, count, template } of ordered) {
    if (count > budget) continue
    const witness = witnesses.get(layer.id)
    const resolved =
      witness && isolatedConsumer(ctx.graph, ctx.nodeIds.get(witness.consumer) ?? '')
        ? witness
        : undefined
    const closed = !template || closedTemplate(ctx, layer, used, resolved)
    const m = ctx.layers.get(guid(record(layer.raw.symbolData)?.symbolID) ?? ''),
      set = ctx.layers.get(m?.parent ?? '')
    if (!closed || !m || !set) continue

    const scopedProof = selectScopedProof(proofs, set, m, layer, node, count)
    if (scopedProof) {
      if (!template && scopedProof()) {
        linked.add(layer.id)
        budget -= count
      }
      continue
    }

    if (!installGroup(set, m, layer, node, count)) continue
    linked.add(layer.id)
    budget -= count
  }
  return linked
}
