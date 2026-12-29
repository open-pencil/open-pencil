import { sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type {
  SceneGraph,
  VariableFormula,
  VariableFormulaNode,
  VariableType,
  VariableValue,
  VariableColorExpression
} from '@open-pencil/scene-graph'
import {
  variableFormulaSchema,
  variableColorExpressionSchema,
  inferFormulaType,
  isEasing,
  MAX_FORMULA_DEPTH
} from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import { extractPluginData } from '../node-change/plugin-data'
import { easingFromKiwi } from '../node-change/variable/easing'
import { visitVariableReferences } from '../node-change/variable/expression'
import { formulaOperatorOfFigmaFunction } from '../node-change/variable/formula'
import { readCollectionHidden, readVariableMetadata } from '../node-change/variable/metadata'
import {
  readLibraryModeIds,
  readModeAttribute,
  readModeConditions,
  readVariableToken,
  withoutTokenPluginData
} from '../node-change/variable/token'
import { mapUnsupportedExpressionReferences } from '../node-change/variable/unsupported'
import { createResourceResolver } from './resource-reference'

export interface UnsupportedVariableExpressionDiagnostic {
  sourceId: string
  modeId: string
  reason: 'unsupported-variable-expression'
}

/** A value an extended collection gives a variable of the collection it extends, which is not read. */
export interface UnsupportedVariableOverrideDiagnostic {
  sourceId: string
  collectionId: string
  variableId: string | undefined
  reason: 'unsupported-variable-override'
}
type ExpressionReporter = (diagnostic: UnsupportedVariableExpressionDiagnostic) => void

class UnsupportedExpressionError extends Error {
  override name = 'UnsupportedExpressionError'
}

function valueOf(
  entry: VariableDataEntry,
  resolve: ReturnType<typeof createResourceResolver>,
  depth = 0
): VariableValue {
  if (depth > MAX_FORMULA_DEPTH) throw new Error('Variable expression is too deeply nested')
  const { value, dataType, resolvedDataType } = entry
  if (!value) throw new Error('Missing variable value')
  const type = dataType ?? resolvedDataType
  if (type === 'ALIAS') {
    const aliasId = resolve(value.alias)
    if (!aliasId) throw new Error('Unresolved variable alias')
    return { aliasId }
  }
  if (type === 'COLOR' && value.colorValue) return structuredClone(value.colorValue)
  if (type === 'BOOLEAN' && value.boolValue !== undefined) return value.boolValue
  if (type === 'STRING' && value.textValue !== undefined) return value.textValue
  if (type === 'FLOAT' && value.floatValue !== undefined) return value.floatValue
  if (type === 'EASING' && value.easingValue) return easingFromKiwi(value.easingValue)
  if (type === 'EXPRESSION') return expressionValue(entry, resolve, depth)
  throw new Error(`Unsupported variable value ${type}`)
}

function expressionValue(
  entry: VariableDataEntry,
  resolve: ReturnType<typeof createResourceResolver>,
  depth: number
): VariableValue {
  const value = entry.value
  if (!value) throw new Error('Missing expression')
  if (value.expressionValue?.expressionFunction === 'COMPOSE_COLOR')
    return colorExpression(entry, resolve)
  const expression = value.expressionValue
  const operator = formulaOperatorOfFigmaFunction(expression?.expressionFunction)
  if (!operator) {
    if (!expression?.expressionFunction) throw new Error('Missing variable expression function')
    throw new UnsupportedExpressionError(
      `Unsupported variable expression ${expression.expressionFunction}`
    )
  }
  const operands = (expression?.expressionArguments ?? []).map((arg) => {
    // A formula needs every variable it uses; one the document lacks keeps the file's tree.
    if ((arg.dataType ?? arg.resolvedDataType) === 'ALIAS' && !resolve(arg.value?.alias))
      throw new UnsupportedExpressionError(`${operator} uses a variable this document lacks`)
    return formulaOperand(valueOf(arg, resolve, depth + 1))
  })
  const node = { operator, operands }
  // Figma writes the result type; a formula of references alone would otherwise leave it open.
  const written = v.safeParse(
    v.picklist(['FLOAT', 'BOOLEAN', 'STRING', 'COLOR']),
    entry.resolvedDataType
  )
  const formula = v.safeParse(variableFormulaSchema, {
    expression: 'FORMULA',
    type: written.success ? written.output : inferredType(node),
    value: node
  })
  // Operands Figma itself would not resolve are kept as written rather than refused.
  if (!formula.success) throw new UnsupportedExpressionError(`Invalid ${operator} expression`)
  return formula.output
}

function inferredType(node: VariableFormulaNode) {
  try {
    return inferFormulaType(node)
  } catch {
    return undefined
  }
}

/** An operand as a formula holds it; a color expression or an easing is not one it can. */
function formulaOperand(operand: VariableValue): VariableFormulaNode {
  if (isEasing(operand)) throw new UnsupportedExpressionError('Formulas do not use easings')
  if (typeof operand !== 'object' || !('expression' in operand)) return operand
  if (operand.expression === 'FORMULA') return operand.value
  throw new UnsupportedExpressionError(`Unsupported nested ${operand.expression} expression`)
}

function colorExpression(
  entry: VariableDataEntry,
  resolve: ReturnType<typeof createResourceResolver>
): VariableColorExpression {
  const expression = entry.value?.expressionValue
  const args = expression?.expressionArguments
  if (expression?.expressionFunction !== 'COMPOSE_COLOR' || args?.length !== 2)
    throw new UnsupportedExpressionError(
      `Unsupported variable expression ${expression?.expressionFunction}`
    )
  // Only literal or alias operands are supported; other functions must not be flattened.
  if (args.some((arg) => arg.dataType === 'EXPRESSION'))
    throw new UnsupportedExpressionError('Unsupported nested color expression')
  const color = valueOf(args[0], resolve)
  const opacity = valueOf(args[1], resolve)
  return v.parse(variableColorExpressionSchema, { expression: 'COMPOSE_COLOR', color, opacity })
}

function modeValues(
  resource: NodeChange,
  modes: readonly string[],
  resolve: ReturnType<typeof createResourceResolver>,
  onUnsupportedExpression?: ExpressionReporter
): Record<string, VariableValue> {
  const entries = resource.variableDataValues?.entries ?? []
  if (!entries.length) throw new Error('Missing mode values')
  const values: Record<string, VariableValue> = {}
  for (const entry of entries) {
    const modeId = guidToString(entry.modeID)
    // A file can hold a value for a mode its collection no longer has; Figma ignores it. The record
    // keeps the entry; the graph has no mode to hold it.
    if (!modes.includes(modeId)) continue
    let value: VariableValue
    try {
      value = valueOf(entry.variableData, resolve)
      // Formulas compute colors, numbers, text and booleans; one held by a timing or an easing is
      // kept as the file wrote it.
      const type = resource.variableResolvedType
      if (isFormula(value) && (type === 'TIMING' || type === 'EASING'))
        throw new UnsupportedExpressionError(
          `A formula cannot give ${resource.variableResolvedType}`
        )
    } catch (error) {
      if (!(error instanceof UnsupportedExpressionError) || !onUnsupportedExpression) throw error
      const data = structuredClone(entry.variableData)
      const references: (string | null)[] = []
      const modeKeys: string[] = []
      mapUnsupportedExpressionReferences(
        data,
        (reference) => {
          references.push(resolve(reference) ?? null)
          return undefined
        },
        (guid) => {
          modeKeys.push(guidToString(guid))
          return guid
        }
      )
      value = {
        expression: 'UNSUPPORTED',
        function: data.value?.expressionValue?.expressionFunction ?? '',
        value: { ...data },
        references,
        modes: modeKeys
      }
      onUnsupportedExpression({
        sourceId: resource.guid ? guidToString(resource.guid) : '',
        modeId,
        reason: 'unsupported-variable-expression'
      })
    }
    if (isFormula(value) && value.type !== resource.variableResolvedType)
      throw new Error(`Expression result type does not match ${resource.variableResolvedType}`)
    values[modeId] = value
  }
  if (Object.keys(values).length === 0) throw new Error('Missing mode values')
  return values
}

function isFormula(value: VariableValue): value is VariableFormula {
  return typeof value === 'object' && 'expression' in value && value.expression === 'FORMULA'
}

type SavedMode = NonNullable<NodeChange['variableSetModes']>[number]

/** Figma lists modes by `sortPosition`; modes without one follow, in saved order. */
function modesInListedOrder(resource: NodeChange): SavedMode[] {
  return sortBy(resource.variableSetModes ?? [], [
    (mode) => !mode.sortPosition,
    (mode) => mode.sortPosition ?? ''
  ])
}

export function defaultModesByCollection(records: readonly NodeChange[]): Map<string, string> {
  const defaults = new Map<string, string>()
  for (const record of records) {
    if (record.type !== 'VARIABLE_SET' || !record.guid) {
      continue
    }
    const first = modesInListedOrder(record).at(0)
    if (first) {
      defaults.set(guidToString(record.guid), guidToString(first.id))
    }
  }
  return defaults
}

export interface DocumentVariables {
  readonly defaultModes: ReadonlyMap<string, string>
  readonly variableIdOf: (reference: NodeChange['variableSetID']) => string | undefined
  collectionsReachedFrom(variableId: string): ReadonlySet<string>
}

interface VariableLinks {
  readonly collection: string | undefined
  readonly aliases: readonly string[]
}

function isVariableResource(record: NodeChange): boolean {
  return record.type === 'VARIABLE' || record.type === 'VARIABLE_SET'
}

export function createDocumentVariables(
  records: readonly NodeChange[],
  whole: (record: NodeChange) => NodeChange = (record) => record
): DocumentVariables {
  const resources = records.filter(isVariableResource)
  const resolve = createResourceResolver(resources)
  const modesOf = collectionModeIds(resources, whole)
  const variables = new Map<string, NodeChange>()
  for (const resource of resources) {
    if (resource.type === 'VARIABLE' && resource.guid) {
      variables.set(guidToString(resource.guid), resource)
    }
  }
  const links = new Map<string, VariableLinks | undefined>()
  const linksOf = (id: string): VariableLinks | undefined => {
    if (!links.has(id)) {
      const header = variables.get(id)
      links.set(id, header ? variableLinks(whole(header), resolve, modesOf) : undefined)
    }
    return links.get(id)
  }
  const reached = new Map<string, ReadonlySet<string>>()
  let defaultModes: ReadonlyMap<string, string> | undefined
  return {
    get defaultModes() {
      defaultModes ??= defaultModesByCollection(
        resources.filter((resource) => resource.type === 'VARIABLE_SET').map(whole)
      )
      return defaultModes
    },
    variableIdOf: resolve,
    collectionsReachedFrom(variableId) {
      let collections = reached.get(variableId)
      if (!collections) {
        collections = collectionsThrough(variableId, linksOf)
        reached.set(variableId, collections)
      }
      return collections
    }
  }
}

/** The modes of each collection record, by collection, read when first asked for. */
export function collectionModeIds(
  resources: readonly NodeChange[],
  whole: (record: NodeChange) => NodeChange = (record) => record
): (collectionId: string) => ReadonlySet<string> | undefined {
  const records = new Map(
    resources.flatMap((record) =>
      record.type === 'VARIABLE_SET' && record.guid ? [[guidToString(record.guid), record]] : []
    )
  )
  const modes = new Map<string, ReadonlySet<string>>()
  return (collectionId) => {
    const record = records.get(collectionId)
    if (!record) return undefined
    let ids = modes.get(collectionId)
    if (!ids) {
      ids = new Set(modesInListedOrder(whole(record)).map((mode) => guidToString(mode.id)))
      modes.set(collectionId, ids)
    }
    return ids
  }
}

/**
 * The collection a variable record names: by its reference, or else as its parent. A key that
 * names more than one collection, as OpenPencil 0.17 saved a library collection pasted twice,
 * names the one whose modes the variable's values are for. Remove that case in 0.19.
 */
export function variableCollectionId(
  variable: NodeChange,
  resolve: ReturnType<typeof createResourceResolver>,
  modesOf: (collectionId: string) => ReadonlySet<string> | undefined
): string | undefined {
  if (variable.variableSetID) {
    const candidates = resolve.candidates(variable.variableSetID)
    if (candidates.length < 2) return candidates[0]
    const mode = variable.variableDataValues?.entries?.[0]?.modeID
    const modeId = mode ? guidToString(mode) : undefined
    return (
      candidates.find((id) => modeId !== undefined && modesOf(id)?.has(modeId)) ?? candidates[0]
    )
  }
  const parent = variable.parentIndex?.guid
  return parent ? guidToString(parent) : undefined
}

function variableLinks(
  variable: NodeChange,
  resolve: ReturnType<typeof createResourceResolver>,
  modesOf: (collectionId: string) => ReadonlySet<string> | undefined
): VariableLinks {
  const collection = variableCollectionId(variable, resolve, modesOf)
  const aliases: string[] = []
  for (const entry of variable.variableDataValues?.entries ?? []) {
    visitVariableReferences(entry.variableData, (reference) => {
      const alias = resolve(reference)
      if (alias) {
        aliases.push(alias)
      }
    })
  }
  return { collection: collection || undefined, aliases }
}

function collectionsThrough(
  variableId: string,
  linksOf: (id: string) => VariableLinks | undefined
): ReadonlySet<string> {
  const collections = new Set<string>()
  const seen = new Set<string>()
  const pending = [variableId]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    const links = linksOf(id)
    if (links?.collection) {
      collections.add(links.collection)
    }
    appendAll(pending, links?.aliases ?? [])
  }
  return collections
}

/** What a document read reports of the variables it cannot read whole. */
export interface VariableReadReporters {
  /** Explicitly preserve expression-valued variables without evaluating them. */
  onUnsupportedVariableExpression?: (diagnostic: UnsupportedVariableExpressionDiagnostic) => void
  /**
   * A variable of a type OpenPencil does not model, such as PAINT: left out, and kept in the file
   * by a save that has the archive. Without it, such a variable refuses the file.
   */
  onUnsupportedVariableType?: (resource: NodeChange) => void
  /** A value of an extended collection, which its variable does not take; the file keeps it. */
  onUnsupportedVariableOverride?: (diagnostic: UnsupportedVariableOverrideDiagnostic) => void
}

/** Names the collection and variable of each override record by their graph ids. */
export function reportVariableOverrides(
  reader: {
    readonly variableOverrides: readonly NodeChange[]
    readonly resources: readonly NodeChange[]
  },
  { onUnsupportedVariableOverride: report }: VariableReadReporters
): void {
  if (!report) return
  const overrides = reader.variableOverrides
  if (overrides.length === 0) return
  const resolve = createResourceResolver(reader.resources)
  for (const record of overrides) {
    const collectionId = resolve(record.variableSetID)
    if (!record.guid || !collectionId) continue
    report({
      sourceId: guidToString(record.guid),
      collectionId,
      variableId: resolve(record.overriddenVariableId),
      reason: 'unsupported-variable-override'
    })
  }
}

/** No invented values or fallback collections: unsupported resources remain explicit. */
export interface VariableResourceReporters {
  /** A record the reader cannot read, such as a variable whose collection is missing. */
  onUnsupported?: (resource: NodeChange) => void
  onUnsupportedExpression?: ExpressionReporter
  /**
   * A variable of a type OpenPencil does not model, such as PAINT. It is left out of the graph
   * and the file keeps its record; without a reporter it refuses the file like any other.
   */
  onUnsupportedType?: (resource: NodeChange) => void
}

export function materializeVariableResources(
  graph: SceneGraph,
  resources: readonly NodeChange[],
  { onUnsupported, onUnsupportedExpression, onUnsupportedType }: VariableResourceReporters = {}
): void {
  const report = (resource: NodeChange, reason: string): void => {
    if (!onUnsupported) throw new Error(`Unsupported document resource ${resource.type}: ${reason}`)
    onUnsupported(structuredClone(resource))
  }
  for (const resource of resources) {
    if (resource.type !== 'VARIABLE_SET') continue
    const modes = modesInListedOrder(resource)
    if (!resource.guid || modes.length === 0) {
      report(resource, 'missing collection identity or modes')
      continue
    }
    const pluginData = withoutTokenPluginData(extractPluginData(resource))
    const conditions = readModeConditions(resource)
    const sources = readLibraryModeIds(resource)
    graph.addCollection({
      id: guidToString(resource.guid),
      name: resource.name ?? 'Variables',
      modes: modes.map((mode) => {
        const modeId = guidToString(mode.id)
        return {
          modeId,
          name: mode.name,
          condition: conditions[modeId],
          libraryModeId: sources[modeId],
          ...(mode.sortPosition ? { sortPosition: mode.sortPosition } : {})
        }
      }),
      defaultModeId: guidToString(modes[0].id),
      variableIds: [],
      modeAttribute: readModeAttribute(resource),
      pluginData: pluginData.length > 0 ? pluginData : undefined,
      key: typeof resource.key === 'string' ? resource.key : undefined,
      version: typeof resource.version === 'string' ? resource.version : undefined,
      ...readCollectionHidden(resource),
      ...(resource.isSoftDeleted ? { deleted: true } : {})
    })
  }
  addVariables(graph, resources, { report, onUnsupportedExpression, onUnsupportedType })
}

const MODELED_VARIABLE_TYPES = new Set<string>([
  'COLOR',
  'BOOLEAN',
  'STRING',
  'FLOAT',
  'EASING',
  'TIMING'
] satisfies VariableType[])

/** Whether OpenPencil models variables of this type; one it does not, such as PAINT, is not read. */
export function isModeledVariableType(
  type: NodeChange['variableResolvedType']
): type is VariableType {
  return type !== undefined && MODELED_VARIABLE_TYPES.has(type)
}

function addVariables(
  graph: SceneGraph,
  resources: readonly NodeChange[],
  {
    report,
    onUnsupportedExpression,
    onUnsupportedType
  }: {
    report: (resource: NodeChange, reason: string) => void
    onUnsupportedExpression?: ExpressionReporter
    onUnsupportedType?: (resource: NodeChange) => void
  }
): void {
  const resolve = createResourceResolver(resources)
  const modesOf = collectionModeIds(resources)
  for (const resource of resources) {
    if (resource.type !== 'VARIABLE') continue
    const type = resource.variableResolvedType
    if (!isModeledVariableType(type)) {
      if (onUnsupportedType) onUnsupportedType(structuredClone(resource))
      else report(resource, `unsupported type ${String(type)}`)
      continue
    }
    const collectionId = variableCollectionId(resource, resolve, modesOf)
    const collection = collectionId && graph.variableCollections.get(collectionId)
    if (!resource.guid || !collection || !collectionId) {
      report(resource, 'unresolved collection or identity')
      continue
    }
    const valuesByMode: Record<string, VariableValue> = {}
    try {
      Object.assign(
        valuesByMode,
        modeValues(
          resource,
          collection.modes.map((mode) => mode.modeId),
          resolve,
          onUnsupportedExpression
        )
      )
    } catch (error) {
      report(resource, error instanceof Error ? error.message : 'Invalid mode value')
      continue
    }
    const metadata = readVariableMetadata(resource)
    graph.addVariable({
      id: guidToString(resource.guid),
      name: resource.name ?? 'Variable',
      type,
      collectionId,
      valuesByMode,
      ...metadata,
      ...readVariableToken(resource, valuesByMode),
      ...(resource.isSoftDeleted || collection.deleted ? { deleted: true } : {})
    })
  }
}
