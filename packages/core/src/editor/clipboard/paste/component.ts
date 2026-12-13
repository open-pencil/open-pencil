import { isEqual } from 'es-toolkit/predicate'

import type { Fill, SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { copyFills, copyStrokes } from '@open-pencil/scene-graph/copy'
import { INSTANCE_OVERRIDE_FIELDS } from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  cloneInstanceOverrideState,
  setInstanceOverride,
  variableModeOverrideField,
  type InstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'
import {
  keepRestoredBoundPaints,
  refreshBoundPaintsIn,
  type AppliedBoundPaints
} from '@open-pencil/scene-graph/variables'

import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

type OverrideField = (typeof INSTANCE_OVERRIDE_FIELDS)[number]

/** Single-precision tolerance matching bound paint color/alpha comparisons. */
const ALPHA_TOLERANCE = 1e-6

/**
 * Whether a copied component from this document can paste as an instance of its live definition:
 * components deleted to the internal page or copied from another document paste as components.
 */
export function canPasteAsInstance(
  graph: SceneGraph,
  node: ClipboardNodeTree,
  sameDocument: boolean
): boolean {
  if (!sameDocument || node.type !== 'COMPONENT') return false
  const live = graph.getNode(node.id)
  if (live?.type !== 'COMPONENT') return false
  const pageId = graph.pageOf(live.id)
  return !pageId || !graph.getNode(pageId)?.internalOnly
}

function setSceneProp<K extends OverrideField>(
  target: Partial<SceneNode>,
  key: K,
  value: SceneNode[K]
): void {
  target[key] = value && typeof value === 'object' ? structuredClone(value) : value
}

function isVariableDerivedOpacity(
  graph: SceneGraph,
  liveNodeId: string,
  variableId: string,
  snapOpacity: number,
  liveOpacity: number,
  appliedEntry: { readonly variableId: string; readonly color: { readonly a: number } } | undefined
): boolean {
  if (snapOpacity === liveOpacity) return true
  if (appliedEntry?.variableId !== variableId) return false
  if (Math.abs(snapOpacity - appliedEntry.color.a) > ALPHA_TOLERANCE) return false
  const liveResolved = graph.resolveColorVariableForNode(liveNodeId, variableId)
  return liveResolved !== undefined && Math.abs(liveOpacity - liveResolved.a) <= ALPHA_TOLERANCE
}

/**
 * Compares two paint lists while ignoring cached RGB and variable-derived alpha differences on
 * paints still bound to the same variable, so a variable edit after copy updates the pasted
 * instance instead of freezing it while preserving explicit opacity edits.
 */
function paintsDiffer<T extends Fill | Stroke>(
  graph: SceneGraph,
  snapshotNode: SceneNode,
  liveNode: SceneNode,
  key: 'fills' | 'strokes',
  snapshotPaints: readonly T[],
  livePaints: readonly T[],
  applied: AppliedBoundPaints
): boolean {
  if (snapshotPaints.length !== livePaints.length) return true
  const nodeApplied = applied.get(snapshotNode.id)
  for (let i = 0; i < snapshotPaints.length; i++) {
    const snap = snapshotPaints[i]
    const live = livePaints[i]
    if (isEqual(snap, live)) continue
    const binding = `${key}/${i}/color`
    const snapVar = snapshotNode.boundVariables[binding]
    if (!snapVar || snapVar !== liveNode.boundVariables[binding]) return true
    const { color: _snapColor, opacity: snapOpacity, ...snapRest } = snap
    const { color: _liveColor, opacity: liveOpacity, ...liveRest } = live
    if (!isEqual(snapRest, liveRest)) return true
    if (
      !isVariableDerivedOpacity(
        graph,
        liveNode.id,
        snapVar,
        snapOpacity,
        liveOpacity,
        nodeApplied?.get(binding)
      )
    ) {
      return true
    }
  }
  return false
}

function diffBoundVariables(
  graph: SceneGraph,
  snapshotNode: SceneNode,
  liveNode: SceneNode,
  updates: Partial<SceneNode>,
  record: (field: string, value?: unknown) => void
): void {
  const fields = new Set([
    ...Object.keys(snapshotNode.boundVariables),
    ...Object.keys(liveNode.boundVariables),
    ...Object.keys(snapshotNode.variableBindingScales),
    ...Object.keys(liveNode.variableBindingScales)
  ])
  const changed = [...fields].filter(
    (field) =>
      snapshotNode.boundVariables[field] !== liveNode.boundVariables[field] ||
      snapshotNode.variableBindingScales[field] !== liveNode.variableBindingScales[field]
  )
  if (changed.length === 0) return

  const bindings = { ...liveNode.boundVariables }
  const scales = { ...liveNode.variableBindingScales }
  let mutated = false
  for (const field of changed) {
    const variableId = snapshotNode.boundVariables[field]
    if (variableId && graph.variables.has(variableId)) {
      bindings[field] = variableId
      if (snapshotNode.variableBindingScales[field] !== undefined) {
        scales[field] = snapshotNode.variableBindingScales[field]
      } else {
        Reflect.deleteProperty(scales, field)
      }
      record(bindingOverrideField(field), variableId)
      mutated = true
    } else if (!variableId) {
      Reflect.deleteProperty(bindings, field)
      Reflect.deleteProperty(scales, field)
      record(bindingOverrideField(field), null)
      mutated = true
    }
  }
  if (!mutated) return
  updates.boundVariables = bindings
  updates.variableBindingScales = scales
}

function diffVariableModes(
  snapshotNode: SceneNode,
  liveNode: SceneNode,
  updates: Partial<SceneNode>,
  record: (field: string, value?: unknown) => void
): void {
  if (isEqual(snapshotNode.variableModes, liveNode.variableModes)) return
  updates.variableModes = { ...snapshotNode.variableModes }
  record('variableModes')
  const collections = new Set([
    ...Object.keys(snapshotNode.variableModes),
    ...Object.keys(liveNode.variableModes)
  ])
  for (const collectionId of collections) {
    if (snapshotNode.variableModes[collectionId] !== liveNode.variableModes[collectionId]) {
      record(variableModeOverrideField(collectionId))
    }
  }
}

/**
 * Applies any overrideable differences between the copied component snapshot and the live
 * component onto the newly created instance so edits made after copying are preserved as
 * instance overrides while untouched properties keep syncing from the main component.
 */
function applySnapshotOverrides(
  graph: SceneGraph,
  instance: SceneNode,
  source: ClipboardNodeTree,
  live: SceneNode,
  applied: AppliedBoundPaints
): void {
  let overrides: InstanceOverrideState | undefined
  const recordOverride = (targetId: string, field: string, value: unknown = true) => {
    overrides ??= cloneInstanceOverrideState(instance.instanceOverrides)
    setInstanceOverride(overrides, instance.id, targetId, field, value)
  }
  const restoredPaints: Array<{
    snapshotId: string
    target: SceneNode
    fills: boolean
    strokes: boolean
  }> = []
  const modeChangedRootIds: string[] = []

  const diffTree = (
    snapshotNode: ClipboardNodeTree,
    liveNode: SceneNode,
    targetNode: SceneNode
  ) => {
    const updates: Partial<SceneNode> = {}
    const record = (field: string, value?: unknown) => recordOverride(targetNode.id, field, value)

    for (const key of INSTANCE_OVERRIDE_FIELDS) {
      if (key === 'boundVariables') {
        diffBoundVariables(graph, snapshotNode, liveNode, updates, record)
        continue
      }
      if (key === 'variableModes') {
        diffVariableModes(snapshotNode, liveNode, updates, record)
        continue
      }
      if (key === 'fills') {
        if (
          paintsDiffer(
            graph,
            snapshotNode,
            liveNode,
            'fills',
            snapshotNode.fills,
            liveNode.fills,
            applied
          )
        ) {
          updates.fills = copyFills(snapshotNode.fills)
          record('fills')
        }
        continue
      }
      if (key === 'strokes') {
        if (
          paintsDiffer(
            graph,
            snapshotNode,
            liveNode,
            'strokes',
            snapshotNode.strokes,
            liveNode.strokes,
            applied
          )
        ) {
          updates.strokes = copyStrokes(snapshotNode.strokes)
          record('strokes')
        }
        continue
      }
      if (isEqual(snapshotNode[key], liveNode[key])) continue
      setSceneProp(updates, key, snapshotNode[key])
      record(key)
    }

    if (Object.keys(updates).length > 0) {
      graph.updateNode(targetNode.id, updates)
      if (updates.fills || updates.strokes || updates.boundVariables) {
        restoredPaints.push({
          snapshotId: snapshotNode.id,
          target: targetNode,
          fills: Boolean(updates.fills),
          strokes: Boolean(updates.strokes)
        })
      }
      if (updates.variableModes) modeChangedRootIds.push(targetNode.id)
    }

    const targetBySourceId = new Map<string, SceneNode>()
    for (const child of graph.getChildren(targetNode.id)) {
      if (child.componentId) targetBySourceId.set(child.componentId, child)
    }
    for (const snapshotChild of snapshotNode.children ?? []) {
      const targetChild = targetBySourceId.get(snapshotChild.id)
      const liveChild = graph.getNode(snapshotChild.id)
      if (targetChild && liveChild) diffTree(snapshotChild, liveChild, targetChild)
    }
  }

  diffTree(source, live, instance)
  if (overrides) graph.updateNode(instance.id, { instanceOverrides: overrides })
  for (const item of restoredPaints) {
    keepRestoredBoundPaints(graph, item.target, applied.get(item.snapshotId), {
      fills: item.fills,
      strokes: item.strokes
    })
  }
  for (const rootId of modeChangedRootIds) refreshBoundPaintsIn(graph, rootId)
}

/**
 * Pastes a copied component as an instance of its live definition under `parentId`, keeping any
 * differences from the snapshot as instance overrides.
 */
export function pasteComponentAsInstance(
  graph: SceneGraph,
  source: ClipboardNodeTree,
  parentId: string,
  applied: AppliedBoundPaints
): SceneNode | null {
  const live = graph.getNode(source.id)
  if (live?.type !== 'COMPONENT') return null

  const sizeOverrides: Partial<SceneNode> = {}
  if (source.width !== live.width) sizeOverrides.width = source.width
  if (source.height !== live.height) sizeOverrides.height = source.height

  const instance = graph.createInstance(source.id, parentId, sizeOverrides)
  if (!instance) return null

  applySnapshotOverrides(graph, instance, source, live, applied)
  return instance
}
