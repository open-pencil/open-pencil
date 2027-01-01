import type { SceneGraph } from '../graph'
import type { Fill, SceneNode } from '../types'

export interface NodeFillSource {
  fills: Fill[]
  boundVariables: Record<string, string>
  variableBindingScales: Partial<Record<string, number>>
}

function withoutFillScales(
  scales: Readonly<Partial<Record<string, number>>>
): Record<string, number> {
  const kept: Record<string, number> = {}
  for (const [field, value] of Object.entries(scales)) {
    if (value !== undefined && !field.startsWith('fills/')) kept[field] = value
  }
  return kept
}

/**
 * A run's fill bindings and scales: its binding map overrides the layer together with inherited
 * fill scales, including an explicit empty map, and unrelated layer metadata stays in scope.
 */
export function textRunFillBindingMetadata(
  node: Pick<SceneNode, 'styleRuns' | 'boundVariables' | 'variableBindingScales'>,
  index: number
): Pick<NodeFillSource, 'boundVariables' | 'variableBindingScales'> {
  let hasOverride = false
  let boundVariables: Record<string, string> = {}
  for (const run of node.styleRuns) {
    if (
      index >= run.start &&
      index < run.start + run.length &&
      Object.hasOwn(run.style, 'boundVariables')
    ) {
      hasOverride = true
      boundVariables = run.style.boundVariables ?? {}
    }
  }
  return hasOverride
    ? {
        boundVariables,
        variableBindingScales: withoutFillScales(node.variableBindingScales)
      }
    : {
        boundVariables: node.boundVariables,
        variableBindingScales: node.variableBindingScales
      }
}

function shiftedFillMetadata<Value>(
  source: Readonly<Partial<Record<string, Value>>>,
  offset: number,
  count: number
): Record<string, Value> {
  const shifted: Record<string, Value> = {}
  const prefix = 'fills/'
  for (const [field, value] of Object.entries(source)) {
    if (value === undefined || !field.startsWith(prefix)) continue
    const slash = field.indexOf('/', prefix.length)
    if (slash === -1) continue
    const index = Number(field.slice(prefix.length, slash))
    if (!Number.isInteger(index) || index < 0 || index >= count) continue
    shifted[`fills/${index + offset}/${field.slice(slash + 1)}`] = value
  }
  return shifted
}

function appendFillSource(
  target: NodeFillSource,
  fills: readonly Fill[],
  boundVariables: Readonly<Partial<Record<string, string>>>,
  variableBindingScales: Readonly<Partial<Record<string, number>>>
) {
  const offset = target.fills.length
  for (const fill of fills) target.fills.push(fill)
  Object.assign(target.boundVariables, shiftedFillMetadata(boundVariables, offset, fills.length))
  Object.assign(
    target.variableBindingScales,
    shiftedFillMetadata(variableBindingScales, offset, fills.length)
  )
}

/**
 * A node's editable fill paints: its layer paints followed by every region that carries its own
 * paints or shared fill style. A text run is the fallback when the layer has no paint of its own.
 */
export function nodeFillSource(graph: SceneGraph, node: SceneNode): NodeFillSource {
  const source: NodeFillSource = {
    fills: [],
    boundVariables: {},
    variableBindingScales: {}
  }
  appendFillSource(source, node.fills, node.boundVariables, node.variableBindingScales)
  for (const region of node.vectorNetwork?.regions ?? []) {
    const style = region.fillStyleId
      ? graph.getSharedStyleNode(region.fillStyleId, 'FILL')
      : undefined
    const fills = region.fills ?? style?.fills ?? []
    appendFillSource(source, fills, style?.boundVariables ?? {}, style?.variableBindingScales ?? {})
  }
  if (source.fills.length > 0) return source
  const run = node.styleRuns.find(({ style }) => style.fills?.length)
  if (run?.style.fills) {
    const metadata = textRunFillBindingMetadata(node, run.start)
    appendFillSource(
      source,
      run.style.fills,
      metadata.boundVariables,
      metadata.variableBindingScales
    )
  }
  return source
}

/** Whether a node's editable fill source contains any paint. */
export function hasNodeFillSource(graph: SceneGraph, node: SceneNode): boolean {
  return nodeFillSource(graph, node).fills.length > 0
}
