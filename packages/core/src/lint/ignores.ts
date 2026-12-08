import { partition, uniqBy } from 'es-toolkit'

import type { LintIgnore, SceneGraph } from '@open-pencil/scene-graph'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

const { lintIgnores } = OPEN_PENCIL_PLUGIN_DATA

export function lintIgnoreKey({ nodeId, ruleId }: LintIgnore): string {
  return `${ruleId}:${nodeId}`
}

export function readLintIgnores(graph: SceneGraph): LintIgnore[] {
  return readPluginData(graph.getNode(graph.rootId)?.pluginData, lintIgnores) ?? []
}

export function writeLintIgnores(graph: SceneGraph, ignores: readonly LintIgnore[]): void {
  const root = graph.getNode(graph.rootId)
  if (!root) {
    return
  }
  const stored =
    ignores.length > 0 ? ignores.map(({ nodeId, ruleId }) => ({ nodeId, ruleId })) : undefined
  graph.updateNode(root.id, { pluginData: withPluginData(root.pluginData, lintIgnores, stored) })
}

export function partitionIgnoredFindings<T extends LintIgnore>(
  findings: readonly T[],
  ignores: readonly LintIgnore[]
): [ignored: T[], shown: T[]] {
  const ignored = new Set(ignores.map(lintIgnoreKey))
  return partition(findings, (finding) => ignored.has(lintIgnoreKey(finding)))
}

export interface LintIgnoreStates {
  live: readonly LintIgnore[]
  before: readonly LintIgnore[]
  after: readonly LintIgnore[]
}

export function restoredLintIgnores(
  { live, before, after }: LintIgnoreStates,
  side: 'before' | 'after'
): LintIgnore[] {
  const [target, other] = side === 'before' ? [before, after] : [after, before]
  const targetKeys = new Set(target.map(lintIgnoreKey))
  const otherKeys = new Set(other.map(lintIgnoreKey))
  const dropped = other.filter((entry) => !targetKeys.has(lintIgnoreKey(entry)))
  const returned = target.filter((entry) => !otherKeys.has(lintIgnoreKey(entry)))
  return nextLintIgnores(nextLintIgnores(live, dropped, false), returned, true)
}

export function nextLintIgnores(
  current: readonly LintIgnore[],
  changes: readonly LintIgnore[],
  ignore: boolean
): LintIgnore[] {
  const changed = new Set(changes.map(lintIgnoreKey))
  const kept = current.filter((entry) => !changed.has(lintIgnoreKey(entry)))
  const added = ignore ? changes.map(({ nodeId, ruleId }) => ({ nodeId, ruleId })) : []
  return uniqBy([...kept, ...added], lintIgnoreKey)
}
