import * as v from 'valibot'

import { timingToCSS } from '@open-pencil/dom-css/export'
import {
  isHiddenFromPublishing,
  VARIABLE_TYPES,
  type SceneGraph,
  type Variable
} from '@open-pencil/scene-graph'
import { colorToHex } from '@open-pencil/scene-graph/color'
import { easingText, formatVariableFormula, isEasing } from '@open-pencil/scene-graph/variables'

import { graphOf } from '#core/figma-api/graph'
import { defineTool } from '#core/tools/schema'

/** A variable's default-mode value as text: hex colors, CSS timings, aliases and formulas by name. */
function variableValueText(variable: Variable, graph: SceneGraph): string {
  const modeId = graph.variableCollections.get(variable.collectionId)?.defaultModeId ?? ''
  const raw = variable.valuesByMode[modeId]

  if (typeof raw === 'object' && 'aliasId' in raw) {
    const alias = graph.variables.get(raw.aliasId)
    return alias ? `→ ${alias.name}` : `→ ${raw.aliasId}`
  }
  if (typeof raw === 'object' && 'r' in raw) return colorToHex(raw).toLowerCase()
  if (isEasing(raw)) return easingText(raw)
  if (variable.type === 'TIMING' && typeof raw === 'number') return timingToCSS(raw)
  if (typeof raw === 'object' && 'expression' in raw) {
    // A formula reads as written, with what it gives now; a composed color by its result.
    const resolved = graph.resolveVariable(variable.id, modeId)
    let result = '—'
    if (typeof resolved === 'object' && 'r' in resolved) result = colorToHex(resolved).toLowerCase()
    else if (isEasing(resolved)) result = easingText(resolved)
    else if (resolved !== undefined) result = String(resolved)
    return raw.expression === 'FORMULA'
      ? `${formatVariableFormula(graph, raw)} = ${result}`
      : result
  }
  return String(raw)
}

function reportedVariable(variable: Variable): Variable {
  return { ...variable, hiddenFromPublishing: isHiddenFromPublishing(variable) }
}

export type ListedVariable = Variable & { value: string }

export interface ListVariablesResult {
  count: number
  /** The collections the listed variables belong to, with their mode names. */
  collections: Array<{ id: string; name: string; modes: string[] }>
  variables: ListedVariable[]
}

export const listVariables = defineTool({
  name: 'list_variables',
  description:
    'List design variables (colors, numbers, strings, booleans, easings, timings), optionally by name or collection. Each has its default-mode value as text.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    query: v.optional(v.pipe(v.string(), v.description('Name substring (case-insensitive)'))),
    collection: v.optional(
      v.pipe(v.string(), v.description('Collection name substring (case-insensitive)'))
    ),
    type: v.optional(v.pipe(v.picklist(VARIABLE_TYPES), v.description('Filter by variable type')))
  }),
  execute: (figma, args): ListVariablesResult => {
    const graph = graphOf(figma)
    const query = args.query?.toLowerCase()
    const collectionQuery = args.collection?.toLowerCase()
    const collections = graph
      .getLiveCollections()
      .filter(
        (collection) => !collectionQuery || collection.name.toLowerCase().includes(collectionQuery)
      )
    const collectionIds = new Set(collections.map((collection) => collection.id))
    const variables = graph
      .getLiveVariables()
      .filter((variable) => !collectionQuery || collectionIds.has(variable.collectionId))
      .filter((variable) => args.type === undefined || variable.type === args.type)
      .filter((variable) => !query || variable.name.toLowerCase().includes(query))
      .map((variable) => ({
        ...reportedVariable(variable),
        value: variableValueText(variable, graph)
      }))
    const usedIds = new Set(variables.map((variable) => variable.collectionId))
    return {
      count: variables.length,
      collections: collections
        .filter((collection) => usedIds.has(collection.id))
        .map((collection) => ({
          id: collection.id,
          name: collection.name,
          modes: collection.modes.map((mode) => mode.name)
        })),
      variables
    }
  }
})

export const getVariable = defineTool({
  name: 'get_variable',
  description: 'Get a variable by ID.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Variable ID'))
  }),
  execute: (figma, { id }) => {
    const variable = graphOf(figma).variables.get(id)
    if (!variable) return { error: `Variable "${id}" not found` }
    return reportedVariable(variable)
  }
})
