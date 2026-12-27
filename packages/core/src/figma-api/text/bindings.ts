import { omit, pick } from 'es-toolkit/object'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  TEXT_BINDABLE_FIELDS,
  type CharacterStyleOverride,
  type SceneGraph,
  type SceneNode,
  type StyleRun,
  type TextBindableField,
  type Variable
} from '@open-pencil/scene-graph'
import { copyFills } from '@open-pencil/scene-graph/copy'
import { instanceScaleFactors, textStyleLengthsThrough } from '@open-pencil/scene-graph/scaling'
import { SHARED_TEXT_STYLE_FIELDS } from '@open-pencil/scene-graph/shared-styles'
import { boundNumberValue, textStyleBoundVariables } from '@open-pencil/scene-graph/variables'

import { parseFigma } from '#core/figma-api/validation'
import { variableAlias, type FigmaVariableAlias } from '#core/figma-api/variables/values'
import { characterStyles, styleRunsWithPatch } from '#core/text/character/style'
import { faceForStyle } from '#core/text/font/names'

import { getStyledTextSegments } from './style'

/** Fields a string variable binds; the rest take numbers. */
const STRING_FIELDS: ReadonlySet<TextBindableField> = new Set(['fontFamily', 'fontStyle'])
const PARAGRAPH_FIELDS = new Set(['paragraphSpacing', 'paragraphIndent'] as const)

function isParagraphField(
  field: TextBindableField
): field is 'paragraphSpacing' | 'paragraphIndent' {
  return (PARAGRAPH_FIELDS as ReadonlySet<string>).has(field)
}

/**
 * The style a text or fill style gives characters that use it, with the reference that keeps
 * them attached; an empty ID detaches them, keeping their values. Null when the document holds
 * no such style, which Figma refuses.
 */
export function rangeSharedStylePatch(
  graph: SceneGraph,
  node: SceneNode,
  kind: 'text' | 'fill',
  styleId: string
): CharacterStyleOverride | null {
  const key = kind === 'text' ? 'textStyleId' : 'fillStyleId'
  if (!styleId) return { [key]: null }
  const style = graph.getSharedStyleNode(styleId, kind === 'text' ? 'TEXT' : 'FILL')
  if (!style) return null
  return sharedStyleRangePatcher(graph, kind, styleId, style)(node)
}

export function sharedStyleRangePatcher(
  graph: SceneGraph,
  kind: 'text' | 'fill',
  styleId: string,
  style: SceneNode
): (node: SceneNode) => CharacterStyleOverride {
  if (kind === 'fill') {
    const fillPatch = { fillStyleId: styleId, fills: copyFills(style.fills) }
    return () => ({ ...fillPatch })
  }
  const textPatch = {
    textStyleId: styleId,
    ...structuredClone(pick(style, SHARED_TEXT_STYLE_FIELDS))
  }
  const bound = styleBoundVariables(graph, style)
  if (bound.length === 0) {
    return (node) => textStyleLengthsThrough(textPatch, instanceScaleFactors(graph, node))
  }
  return (node) =>
    textStyleLengthsThrough(
      { ...textPatch, ...boundValues(graph, node, bound) },
      instanceScaleFactors(graph, node)
    )
}

function isTextBindableField(field: string): field is TextBindableField {
  return (TEXT_BINDABLE_FIELDS as readonly string[]).includes(field)
}

type FieldBinding = readonly [TextBindableField, Variable]

function styleBoundVariables(graph: SceneGraph, style: SceneNode): FieldBinding[] {
  const bound: FieldBinding[] = []
  for (const [field, variableId] of Object.entries(textStyleBoundVariables(style))) {
    const variable = graph.variables.get(variableId)
    if (variable && isTextBindableField(field)) {
      bound.push([field, variable])
    }
  }
  return bound
}

function boundValues(
  graph: SceneGraph,
  node: SceneNode,
  bound: readonly FieldBinding[]
): CharacterStyleOverride {
  const values: CharacterStyleOverride = {}
  for (const [field, variable] of bound) {
    Object.assign(values, boundValue(graph, node, field, variable))
  }
  return values
}

/** Figma's message for a text field it cannot bind. */
export function assertTextBindableField(method: string, field: unknown): TextBindableField {
  return parseFigma(v.picklist(TEXT_BINDABLE_FIELDS), field, method, 'field')
}

/** The variable a binding takes: one the document holds, of the type the field takes. */
function boundVariable(
  graph: SceneGraph,
  method: string,
  field: TextBindableField,
  variable: unknown
): Variable {
  const id = (variable as { id?: unknown } | null)?.id
  const found = typeof id === 'string' ? graph.variables.get(id) : undefined
  if (!found) throw new Error(`in ${method}: Variable not found`)
  const expected = STRING_FIELDS.has(field) ? 'STRING' : 'FLOAT'
  if (found.type !== expected) {
    throw new Error(
      `in ${method}: Cannot bind a ${found.type} variable to "${field}", which takes ${expected}`
    )
  }
  return found
}

/** What the characters show for a bound field: the variable's value in their mode. */
function boundValue(
  graph: SceneGraph,
  node: SceneNode,
  field: TextBindableField,
  variable: Variable
): CharacterStyleOverride {
  if (STRING_FIELDS.has(field)) {
    const value = graph.resolveVariableForNode(node.id, variable.id)
    if (typeof value !== 'string') return {}
    if (field === 'fontFamily') return { fontFamily: value }
    // A style variable names a face of the text's family, as its font names it.
    const face = faceForStyle(node.fontFamily, value)
    return { fontWeight: face.weight, italic: face.italic, fontStyle: face.style }
  }
  const value = graph.resolveNumberVariableForNode(node.id, variable.id)
  if (value === undefined || !Number.isFinite(value) || isParagraphField(field)) return {}
  return { [field]: boundNumberValue(field, value) }
}

/**
 * The runs that bind `field` of `text[start, end)` to a variable, or unbind it, showing the
 * variable's value there as Figma does, and the value a bound paragraph spacing or indent gives
 * the range's paragraphs.
 */
/** The characters from `start` to `end` in stretches that share every binding. */
function bindingGroups(node: SceneNode, start: number, end: number) {
  const groups: { start: number; end: number; boundVariables: Record<string, string> }[] = []
  for (const [offset, style] of characterStyles(node, start, end).entries()) {
    const last = groups.at(-1)
    const { boundVariables } = style
    if (last && isEqual(last.boundVariables, boundVariables)) last.end++
    else groups.push({ start: start + offset, end: start + offset + 1, boundVariables })
  }
  return groups
}

export function rangeBindingChanges(
  graph: SceneGraph,
  node: SceneNode,
  start: number,
  end: number,
  field: TextBindableField,
  variable: unknown
): { styleRuns: StyleRun[]; paragraphValue: number | null } {
  const bound =
    variable === null ? null : boundVariable(graph, 'setRangeBoundVariable', field, variable)
  const value = bound
    ? textStyleLengthsThrough(
        boundValue(graph, node, field, bound),
        instanceScaleFactors(graph, node)
      )
    : {}
  let styleRuns = node.styleRuns
  // Characters bound apart keep their other bindings, their fills' colours included. Figma lists
  // those on the paints rather than in a segment's bindings, so the characters are grouped by
  // all their bindings here, not by the segments Figma reports.
  for (const group of bindingGroups(node, start, end)) {
    const ids = group.boundVariables
    const boundVariables = bound ? { ...ids, [field]: bound.id } : omit(ids, [field])
    styleRuns = styleRunsWithPatch({ ...node, styleRuns }, group.start, group.end, {
      ...value,
      boundVariables
    })
  }
  const resolved = bound ? graph.resolveNumberVariableForNode(node.id, bound.id) : undefined
  const paragraphValue =
    isParagraphField(field) && resolved !== undefined && Number.isFinite(resolved)
      ? Math.max(0, resolved)
      : null
  return { styleRuns, paragraphValue }
}

export function runsUnboundFrom(
  runs: readonly StyleRun[],
  field: TextBindableField
): StyleRun[] | null {
  if (!runs.some((run) => run.style.boundVariables?.[field])) {
    return null
  }
  return runs.flatMap((run) => {
    const own = run.style.boundVariables
    if (!own?.[field]) {
      return [run]
    }
    const kept = omit(own, [field])
    const style = isEmptyObject(kept)
      ? omit(run.style, ['boundVariables'])
      : { ...run.style, boundVariables: kept }
    return isEmptyObject(style) ? [] : [{ ...run, style }]
  })
}

/** The variable `field` of every character of the range is bound to, `null`, or `mixed`. */
export function getRangeBoundVariable(
  node: SceneNode,
  start: number,
  end: number,
  field: TextBindableField,
  mixed: symbol
): FigmaVariableAlias | null | symbol {
  const segments = getStyledTextSegments(node, ['boundVariables'], start, end)
  const ids = new Set(
    segments.map(
      (segment) =>
        (segment.boundVariables as Partial<Record<string, FigmaVariableAlias>> | undefined)?.[field]
          ?.id ?? null
    )
  )
  if (ids.size > 1) return mixed
  const [id] = ids
  return id ? variableAlias(id) : null
}
