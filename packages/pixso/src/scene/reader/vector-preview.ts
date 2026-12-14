import { isEqual } from 'es-toolkit'

import { extractExportSettings } from '@open-pencil/fig/node-change'
import type { SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { duplicateVectorCache, matchesDuplicateVectorPreview } from '../duplicate-vector-cache'
import type { InstanceContext } from '../instance/links'
import { rootWidthAlias } from '../unit-vector'
import { compareVectorPaint, vectorPaintClaims } from '../vector-local-paint'
import { guid, record, type PixsoLayer as Layer } from '../wire'

type VectorRecovery = 'cache' | 'width' | 'paint'

function verifyVectorClaims(
  { graph, resources }: InstanceContext,
  layer: Layer,
  base: Layer,
  children: readonly Layer[],
  node: SceneNode,
  scope: VectorRecovery
) {
  const raws = children.map((c) => c.raw)
  const paintProof = scope === 'paint' ? vectorPaintClaims(layer.raw, base.raw, raws) : undefined
  if (scope === 'paint' && !paintProof) return undefined
  const proof =
    paintProof ?? (scope === 'width' ? rootWidthAlias(layer.raw, base.raw, raws) : undefined)
  let alias: string | undefined
  if (scope === 'width' || paintProof?.widthBinding) {
    alias = proof && resources.variables.exactLengthAliases(layer.raw, ['width'])?.width
    const width = alias && graph.resolveNumberVariableForNode(node.id, alias)
    if (!alias || !proof || node.width !== proof.width || width !== node.width) return undefined
  } else if (!paintProof && !duplicateVectorCache(layer.raw, base.raw, raws)) return undefined
  return { alias, paintProof, preset: proof?.masterPreset }
}

function compareVectorPreview(
  { graph, nodeIds, resources }: InstanceContext,
  master: SceneNode,
  node: SceneNode,
  children: readonly Layer[],
  { preset, paintProof }: NonNullable<ReturnType<typeof verifyVectorClaims>>
) {
  const pairs = graph.getChildren(master.id).flatMap((source, i) => {
    const copy = graph.getNode(node.childIds[i])
    const original = children.at(i)
    return copy && original && nodeIds.get(original.id) === source.id ? [{ source, copy }] : []
  })
  const settings = preset && extractExportSettings({ exportSettings: preset })
  if (preset && settings?.length !== 1) return undefined
  const sceneMaster =
    settings && isEqual(master.exportSettings, settings)
      ? { ...master, exportSettings: [] }
      : master
  const paintPlans = pairs.map(({ source, copy }, index) =>
    compareVectorPaint(
      graph,
      resources.variables,
      source,
      copy,
      paintProof?.children.get(children[index].id)
    )
  )
  const proven = paintPlans.filter((plan) => plan !== undefined)
  if (proven.length !== pairs.length) return undefined
  const normalized = proven.map(({ view: copy }, index) => ({
    source: pairs[index].source,
    copy
  }))
  return matchesDuplicateVectorPreview(sceneMaster, node, normalized)
    ? { pairs, proven, settings }
    : undefined
}

export function linkDuplicateVectors(
  context: InstanceContext,
  layer: Layer,
  node: SceneNode,
  scope: VectorRecovery
) {
  const { componentStatus, layers, graph, nodeIds, children } = context
  const target = guid(record(layer.raw.symbolData)?.symbolID)
  if (!target || !componentStatus.get(target)) return false
  const base = layers.get(target)
  const master = graph.getNode(nodeIds.get(target) ?? '')
  const originals = children.get(target)
  if (!base || !master || !originals || originals.length !== node.childIds.length) return false
  const wireProof = verifyVectorClaims(context, layer, base, originals, node, scope)
  if (!wireProof) return false
  const sceneProof = compareVectorPreview(context, master, node, originals, wireProof)
  if (!sceneProof) return false
  const { alias, preset } = wireProof
  const { pairs, proven, settings } = sceneProof
  if (preset && settings)
    graph.updateNode(master.id, {
      exportSettings: settings,
      source: {
        ...master.source,
        fig: {
          ...master.source.fig,
          rawNodeFields: { ...master.source.fig.rawNodeFields, exportSettings: preset }
        }
      }
    })
  for (const { source, copy } of pairs) graph.updateNode(copy.id, { componentId: source.id })
  graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
  if (alias) graph.bindVariable(node.id, 'width', alias)
  for (const [index, { claims }] of proven.entries()) {
    if (claims.length) recordInstanceOverride(graph, pairs[index].copy.id, claims)
  }
  if (Object.hasOwn(layer.raw, 'visible')) recordInstanceOverride(graph, node.id, ['visible'])
  return true
}
