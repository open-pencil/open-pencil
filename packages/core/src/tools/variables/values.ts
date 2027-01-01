import { omit } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import {
  VARIABLE_TYPES,
  type ColorProfile,
  type SceneGraph,
  type TokenExpression,
  type Variable,
  type VariableType
} from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { parseCSSEasing, parseCSSTime } from '@open-pencil/scene-graph/css'
import { parseVariableFormula, VariableFormulaError } from '@open-pencil/scene-graph/variables'

import { tokenCSSValue } from '#core/editor/variables/css'
import type { FigmaVariableValue } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { figmaEasing, isFigmaEasingType } from '#core/figma-api/variables/easing'
import {
  assertLocal,
  assertVariableName,
  type FigmaVariable,
  writeVariableValue
} from '#core/figma-api/variables/variable'
import { defineTool } from '#core/tools/schema'

const VALUE_FORMATS =
  'hex for COLOR, a number for FLOAT, true or false for BOOLEAN, 250ms or 0.25s for TIMING, and for EASING a preset (EASE_IN, EASE_OUT, EASE_IN_AND_OUT, LINEAR, EASE_IN_BACK, EASE_OUT_BACK, EASE_IN_AND_OUT_BACK, GENTLE, QUICK, BOUNCY, SLOW, HOLD) or a CSS cubic-bezier()'

/** A tool's text as the value `setValueForMode` takes for this type, or why it is not one. */
function parseVariableValue(
  type: VariableType,
  value: string,
  profile: ColorProfile
): { value: FigmaVariableValue } | { error: string } {
  if (type === 'COLOR') return { value: parseColor(value, profile) }
  if (type === 'BOOLEAN') return { value: value === 'true' }
  if (type === 'STRING') return { value }
  if (type === 'FLOAT') {
    const number = Number(value)
    return Number.isFinite(number) ? { value: number } : { error: `"${value}" is not a number` }
  }
  if (type === 'TIMING') {
    const seconds = parseCSSTime(value)
    return seconds === null
      ? { error: `"${value}" is not a time such as 250ms or 0.25s` }
      : { value: seconds }
  }
  const name = value.trim().toUpperCase()
  if (isFigmaEasingType(name)) return { value: { type: name } }
  const easing = parseCSSEasing(value)
  return easing
    ? { value: figmaEasing(easing) }
    : { error: `"${value}" is not an easing preset or a CSS cubic-bezier()` }
}

export const createVariable = defineTool({
  name: 'create_variable',

  description: 'Create a new variable in a collection.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    name: v.pipe(v.string(), v.description('Variable name')),
    type: v.pipe(v.picklist(VARIABLE_TYPES), v.description('Variable type')),
    collection_id: v.pipe(v.string(), v.description('Collection ID')),
    value: v.optional(v.pipe(v.string(), v.description(`Initial value: ${VALUE_FORMATS}`)))
  }),
  execute: (figma, args) => {
    // The value is checked first, so a value the variable cannot hold creates nothing.
    const parsed =
      args.value === undefined
        ? undefined
        : parseVariableValue(args.type, args.value, graphOf(figma).documentColorSpace)
    if (parsed && 'error' in parsed) return parsed
    const variable = figma.variables.createVariable(args.name, args.collection_id, args.type)
    if (parsed) {
      for (const modeId of Object.keys(variable.valuesByMode))
        variable.setValueForMode(modeId, parsed.value)
    }
    return graphOf(figma).variables.get(variable.id)
  }
})

const FORMULA_FORMAT =
  'a formula over numbers and other variables, each in braces, such as {space/base} * 2 + 4; the canvas evaluates it and .fig files keep it'
const CSS_FORMAT =
  'CSS for this mode, such as calc(var(--space-base) * 2 + 4px) or clamp(1rem, 4vw, 1.5rem). Arithmetic over numbers, lengths and tokens becomes the formula it computes; anything else, such as % or vw, is written to CSS export while the canvas keeps drawing the value. An empty string clears it'

/** Write a formula's or CSS's result into one mode, or say why it cannot be written. */
function writeModeSource(
  graph: SceneGraph,
  id: string,
  mode: string,
  source: { formula: string } | { css: string }
): { value: unknown; css?: string } | { error: string } {
  const variable = graph.variables.get(id)
  if (!variable) return { error: `Variable "${id}" not found` }
  if (!graph.variableCollections.get(variable.collectionId)?.modes.some((m) => m.modeId === mode))
    return { error: `Mode "${mode}" not found in the variable's collection` }
  if ('formula' in source) {
    try {
      const { value, resolved } = parseVariableFormula(graph, id, mode, source.formula)
      writeVariableValue(graph, variable, mode, value)
      return { value: resolved }
    } catch (error) {
      if (error instanceof VariableFormulaError) return { error: error.message }
      throw error
    }
  }
  const result = tokenCSSValue(graph, id, mode, source.css)
  if (!result) return { error: `Variable "${id}" not found` }
  // CSS that becomes a formula replaces the mode's expression, which export would read first.
  setModeExpression(
    graph,
    variable,
    mode,
    result.kind === 'formula' ? undefined : result.expression
  )
  if (result.kind === 'formula') {
    writeVariableValue(graph, variable, mode, result.value)
    return { value: graph.resolveVariable(id, mode) }
  }
  return { value: variable.valuesByMode[mode], css: result.expression?.css }
}

function setModeExpression(
  graph: SceneGraph,
  variable: Variable,
  mode: string,
  expression: TokenExpression | undefined
) {
  if (!expression && !variable.expressions?.[mode]) return
  graph.willChangeVariable(variable.id)
  const others = omit(variable.expressions ?? {}, [mode])
  const expressions = expression ? { ...others, [mode]: expression } : others
  if (isEmptyObject(expressions)) delete variable.expressions
  else variable.expressions = expressions
}

/** Write the one of value, formula and CSS that is given into a mode. */
function writeMode(
  graph: SceneGraph,
  variable: FigmaVariable,
  mode: string,
  { value = '', formula, css }: { value?: string; formula?: string; css?: string }
): { value: unknown; css?: string } | { error: string } {
  if (formula !== undefined || css !== undefined) {
    // As the value's write does, through the plugin API's refusal.
    assertLocal('setValueForMode', 'variable', variable.remote)
    const source = formula !== undefined ? { formula } : { css: css ?? '' }
    return writeModeSource(graph, variable.id, mode, source)
  }
  const parsed = parseVariableValue(variable.resolvedType, value, graph.documentColorSpace)
  if ('error' in parsed) return parsed
  variable.setValueForMode(mode, parsed.value)
  return { value: parsed.value }
}

export const setVariable = defineTool({
  name: 'set_variable',

  description:
    'Set the value of a variable in a mode, with exactly one of value, formula, or css, or rename it with name. One call can do both.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Variable ID')),
    name: v.optional(
      v.pipe(
        v.string(),
        v.description(
          'New name, unique in the collection and without . { or }; bindings keep working'
        )
      )
    ),
    mode: v.optional(v.pipe(v.string(), v.description('Mode ID the value is for'))),
    value: v.optional(v.pipe(v.string(), v.description(`Value: ${VALUE_FORMATS}`))),
    formula: v.optional(v.pipe(v.string(), v.description(`Formula: ${FORMULA_FORMAT}`))),
    css: v.optional(v.pipe(v.string(), v.description(`CSS: ${CSS_FORMAT}`)))
  }),
  execute: (figma, args) => {
    const { id, name, mode } = args
    const given = [args.value, args.formula, args.css].filter((part) => part !== undefined)
    const renamesOnly = name !== undefined && mode === undefined && given.length === 0
    if (!renamesOnly && given.length !== 1)
      return { error: 'Give exactly one of value, formula, or css' }
    const variable = figma.variables.getVariableById(id)
    if (!variable) return { error: `Variable "${id}" not found` }
    if (renamesOnly) {
      variable.name = name
      return { id, name }
    }
    if (mode === undefined) return { error: 'Give the mode the value is for' }
    const graph = graphOf(figma)
    // The name is checked first, so a refused one leaves the value as it was.
    if (name !== undefined)
      assertVariableName(graph, 'set_name', name, variable.variableCollectionId, id)
    const written = writeMode(graph, variable, mode, args)
    if ('error' in written) return written
    if (name === undefined) return { id, mode, ...written }
    variable.name = name
    return { id, name, mode, ...written }
  }
})

export const deleteVariable = defineTool({
  name: 'delete_variable',

  description: 'Delete a variable.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Variable ID'))
  }),
  execute: (figma, { id }) => {
    const variable = figma.variables.getVariableById(id)
    if (!variable) return { error: `Variable "${id}" not found` }
    variable.remove()
    return { deleted: id }
  }
})
