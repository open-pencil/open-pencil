import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import { instanceScaleFactors } from '../scaling/levels'
import { isTextStyleLength } from '../scaling/node'
import { scaledThroughFloat32 } from '../scaling/precision'
import { pixelLength } from '../text/lengths'
import type { CharacterStyleOverride, SceneNode, StyleRun, TextLength } from '../types'
import { refreshedRunFills } from './paints'
import {
  createStyleBindingLookup,
  effectiveRunBoundVariables,
  type TextStyleLookup,
  type VariableBindings
} from './style-bindings'
import { boundFace } from './values'

/** Fields a bound number sets as a length in pixels, as Figma's do, whatever unit they held. */
const TEXT_LENGTH_FIELDS: ReadonlySet<string> = new Set(['lineHeight', 'letterSpacing'])

/** Fields of a range of characters a bound number gives its value. */
export const NUMERIC_RUN_FIELDS = ['fontSize', 'fontWeight', 'letterSpacing', 'lineHeight'] as const

/** A bound number as the field stores it. */
export function boundNumberValue(field: string, value: number): number | TextLength {
  return TEXT_LENGTH_FIELDS.has(field) ? pixelLength(value) : value
}

type RunHolder = Pick<SceneNode, 'id' | 'styleRuns' | 'componentScale'>

/**
 * The runs a text's character bindings resolve to in its mode, when a bound number, font family
 * or font style, or a bound colour of a range's own fills, differs from what its characters hold.
 */
export function resolvedRunBindings(
  graph: SceneGraph,
  node: RunHolder,
  styles: TextStyleLookup = createStyleBindingLookup(graph)
): Pick<Partial<SceneNode>, 'styleRuns'> {
  const resolved = resolvedRuns(graph, node, (run) => effectiveRunBoundVariables(run, styles))
  const runs = resolved.styleRuns ?? node.styleRuns
  let painted: StyleRun[] | undefined
  for (const [index, run] of runs.entries()) {
    const fills = refreshedRunFills(graph, node.id, run.style)
    if (!fills) continue
    painted ??= [...runs]
    painted[index] = { ...run, style: { ...run.style, fills } }
  }
  return painted ? { styleRuns: painted } : resolved
}

/** The runs, when any is another one than the node holds. */
function changedRuns(
  node: RunHolder,
  styleRuns: StyleRun[]
): Pick<Partial<SceneNode>, 'styleRuns'> {
  return styleRuns.some((run, index) => run !== node.styleRuns[index]) ? { styleRuns } : {}
}

/** A range's style in the font family and style its bindings name, itself when it has them. */
function styleWithBoundFace(
  graph: SceneGraph,
  nodeId: string,
  style: CharacterStyleOverride,
  bound: VariableBindings
): CharacterStyleOverride {
  const resolve = (variableId: string | undefined) =>
    variableId ? graph.resolveVariableForNode(nodeId, variableId) : undefined
  const face = boundFace(style, resolve(bound.fontFamily), resolve(bound.fontStyle))
  return isEmptyObject(face) ? style : { ...style, ...face }
}

/** The runs whose font family or style differs from the one their bindings name in its mode. */
export function resolvedRunFaces(
  graph: SceneGraph,
  node: RunHolder,
  styles: TextStyleLookup = createStyleBindingLookup(graph)
): Pick<Partial<SceneNode>, 'styleRuns'> {
  const styleRuns = node.styleRuns.map((run): StyleRun => {
    const bound = effectiveRunBoundVariables(run, styles)
    const style = styleWithBoundFace(graph, node.id, run.style, bound)
    return style === run.style ? run : { ...run, style }
  })
  return changedRuns(node, styleRuns)
}

/** The runs in the bound numbers and fonts `runBindings` gives each, where one differs. */
export function resolvedRuns(
  graph: SceneGraph,
  node: RunHolder,
  runBindings: (run: StyleRun) => VariableBindings
): Pick<Partial<SceneNode>, 'styleRuns'> {
  let factors: number[] | undefined
  // The holder may carry a scale a sync is about to give the layer.
  const levels = () => {
    const placed = graph.getNode(node.id)
    factors ??= placed
      ? instanceScaleFactors(graph, { ...placed, componentScale: node.componentScale })
      : [node.componentScale]
    return factors
  }
  const styleRuns = node.styleRuns.map((run): StyleRun => {
    const bound = runBindings(run)
    let style = run.style
    for (const field of NUMERIC_RUN_FIELDS) {
      const variableId = bound[field]
      if (!variableId) continue
      const value = graph.resolveNumberVariableForNode(node.id, variableId)
      if (value === undefined || !Number.isFinite(value)) continue
      const scaled = isTextStyleLength(field) ? scaledThroughFloat32(value, levels()) : value
      const next = boundNumberValue(field, scaled)
      if (isEqual(style[field], next)) continue
      style = { ...style, [field]: next }
    }
    style = styleWithBoundFace(graph, node.id, style, bound)
    return style === run.style ? run : { ...run, style }
  })
  return changedRuns(node, styleRuns)
}
