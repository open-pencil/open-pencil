import { difference } from 'es-toolkit/array'
import { omit, omitBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import {
  isModeAttributeName,
  type TokenExpression,
  type Variable,
  type VariableCollection,
  type VariableType,
  type VariableValue
} from '@open-pencil/scene-graph'
import {
  everyVariableIdOf,
  tokenExpressionForValue,
  type BindingScope
} from '@open-pencil/scene-graph/variables'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { reconcileVariableLayouts } from '#core/layout/variables'

import { tokenCSSValue } from './css'

/** What a variable means as a design token beyond its values: how CSS and code read it. */
export type VariableTokenFields = Pick<
  Variable,
  'unit' | 'expressions' | 'scopes' | 'codeSyntax' | 'description' | 'hiddenFromPublishing'
>

/** A mode's value with the CSS expression written for it, which the value must keep matching. */
interface ModeEntry {
  value: VariableValue | undefined
  expression: TokenExpression | undefined
}

function modeEntry(variable: Variable, modeId: string): ModeEntry {
  return structuredClone({
    value: variable.valuesByMode[modeId],
    expression: variable.expressions?.[modeId]
  })
}

function setModeEntry(variable: Variable, modeId: string, entry: ModeEntry) {
  const { value, expression } = structuredClone(entry)
  const values = omit(variable.valuesByMode, [modeId])
  variable.valuesByMode = value === undefined ? values : { ...values, [modeId]: value }
  const others = omit(variable.expressions ?? {}, [modeId])
  const expressions: Record<string, TokenExpression> = expression
    ? { ...others, [modeId]: expression }
    : others
  if (isEmptyObject(expressions)) delete variable.expressions
  else variable.expressions = expressions
}

export function createVariableActions(ctx: EditorContext) {
  /**
   * Re-resolves the layers a change to what variables resolve to can reach: those bound to the
   * changed variables or to variables aliasing them. Every other variable change, such as adding,
   * renaming, reordering, or a token field, changes nothing the canvas draws, so it only refreshes
   * the views and leaves the canvas's recorded pictures in place. Records written into the graph
   * without an editor action, such as a collaborator's, take effect through it.
   */
  function refreshVariables(scope: BindingScope) {
    reconcileVariableLayouts(ctx.graph, scope)
    ctx.requestRender()
  }

  /** A variable to write into, reported to the graph as about to change. */
  function changingVariable(id: string): Variable | undefined {
    const variable = ctx.graph.variables.get(id)
    if (variable) ctx.graph.willChangeVariable(id)
    return variable
  }

  /** A collection to write into, reported to the graph as about to change. */
  function changingCollection(id: string): VariableCollection | undefined {
    const collection = ctx.graph.variableCollections.get(id)
    if (collection) ctx.graph.willChangeCollection(id)
    return collection
  }

  /** Every variable in a collection, the ones a change to its modes can reach. */
  function collectionScope(collectionId: string): BindingScope {
    return { variables: everyVariableIdOf(ctx.graph, collectionId) }
  }

  function getVariablesByType(type: VariableType) {
    return ctx.graph.getVariablesByType(type)
  }

  function getVariable(id: string) {
    return ctx.graph.variables.get(id)
  }

  function resolveColorVariable(id: string) {
    return ctx.graph.resolveColorVariable(id)
  }

  function resolveNumberVariable(id: string) {
    return ctx.graph.resolveNumberVariable(id)
  }

  function getVariablesForCollection(collectionId: string) {
    return ctx.graph.getVariablesForCollection(collectionId)
  }

  function getCollection(id: string) {
    return ctx.graph.variableCollections.get(id)
  }

  function getCollections() {
    return ctx.graph.getLiveCollections()
  }

  function getCollectionCount() {
    return ctx.graph.getLiveCollections().length
  }

  function getVariableCount() {
    return ctx.graph.getLiveVariables().length
  }

  /**
   * Runs a change of variables or collections as one undo step that leaves the selection be. A
   * change that re-resolves layers does so inside it, so the step puts back what they showed.
   */
  function record<T>(label: string, run: () => T, coalesceKey?: string): T {
    return recordEdit(ctx, { label, selection: 'keep', coalesceKey }, run)
  }

  function renameCollection(id: string, newName: string) {
    if (!ctx.graph.variableCollections.has(id)) return
    record('Rename collection', () => {
      const collection = changingCollection(id)
      if (collection) collection.name = newName
    })
    ctx.requestRefresh()
  }

  function addCollection(collection: VariableCollection) {
    record('Add collection', () => ctx.graph.addCollection(collection))
    ctx.requestRefresh()
  }

  function removeCollection(id: string) {
    const collection = ctx.graph.variableCollections.get(id)
    if (!collection || collection.deleted) return
    const scope: BindingScope = { variables: [...collection.variableIds] }
    record('Remove collection', () => {
      ctx.graph.deleteCollection(id)
      refreshVariables(scope)
    })
  }

  function addVariable(variable: Variable) {
    record('Add variable', () => ctx.graph.addVariable(variable))
    ctx.requestRefresh()
  }

  function removeVariable(id: string) {
    const variable = ctx.graph.variables.get(id)
    if (!variable || variable.deleted) return
    // Undo puts the variable back where it was: its collection's order is recorded with it.
    record('Remove variable', () => {
      ctx.graph.deleteVariable(id)
      refreshVariables({ variables: [id] })
    })
  }

  /** Puts a collection's variables in `order`; ids it does not hold are ignored. */
  function placeVariables(collectionId: string, order: readonly string[]) {
    const collection = changingCollection(collectionId)
    if (!collection) return
    const held = new Set(collection.variableIds)
    const placed = order.filter((id) => held.has(id))
    const rest = difference(collection.variableIds, placed)
    collection.variableIds = [...placed, ...rest]
  }

  /** Reorders a collection's variables in one undo step; the order is what files and lists show. */
  function setVariableOrder(collectionId: string, order: readonly string[]) {
    if (!ctx.graph.variableCollections.has(collectionId)) return
    record('Reorder variables', () => placeVariables(collectionId, order))
    ctx.requestRefresh()
  }

  /** Copies a variable, values and token fields included, right after the original. */
  function duplicateVariable(id: string, name: string): string | undefined {
    const source = ctx.graph.variables.get(id)
    const collection = source && ctx.graph.variableCollections.get(source.collectionId)
    if (!source || source.deleted || !collection) {
      return undefined
    }
    const copy = record('Duplicate variable', () => {
      const created = ctx.graph.createVariable(name, source.type, source.collectionId)
      const duplicate: Variable = { ...structuredClone(source), id: created.id, name }
      ctx.graph.addVariable(duplicate)
      const order = collection.variableIds.filter((candidate) => candidate !== duplicate.id)
      order.splice(order.indexOf(id) + 1, 0, duplicate.id)
      placeVariables(collection.id, order)
      return duplicate
    })
    ctx.requestRefresh()
    return copy.id
  }

  function renameVariable(id: string, newName: string) {
    if (!ctx.graph.variables.has(id)) return
    record('Rename variable', () => {
      const variable = changingVariable(id)
      if (variable) variable.name = newName
    })
    ctx.requestRefresh()
  }

  function addMode(collectionId: string, name?: string): string | undefined {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return undefined
    const modeName = name ?? `Mode ${collection.modes.length + 1}`
    return record('Add mode', () => {
      const modeId = ctx.graph.createMode(collectionId, modeName)
      if (modeId) refreshVariables(collectionScope(collectionId))
      return modeId
    })
  }

  function removeMode(collectionId: string, modeId: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection || collection.modes.length <= 1) return
    if (!collection.modes.some((m) => m.modeId === modeId)) return
    // The mode's place, its values, and whether it was the default come back with undo.
    record('Remove mode', () => {
      ctx.graph.removeMode(collectionId, modeId)
      refreshVariables(collectionScope(collectionId))
    })
  }

  function renameMode(collectionId: string, modeId: string, newName: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    const mode = collection.modes.find((m) => m.modeId === modeId)
    if (!mode) return
    record('Rename mode', () => ctx.graph.renameMode(collectionId, modeId, newName))
    ctx.requestRefresh()
  }

  function setDefaultMode(collectionId: string, modeId: string) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    // Setting a default moves it first; undo restores the column order too.
    record('Set default mode', () => {
      ctx.graph.setDefaultMode(collectionId, modeId)
      refreshVariables(collectionScope(collectionId))
    })
  }

  function duplicateMode(collectionId: string, sourceModeId: string): string | undefined {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return undefined
    const sourceMode = collection.modes.find((m) => m.modeId === sourceModeId)
    if (!sourceMode) return undefined
    const modeName = `${sourceMode.name} copy`
    return record('Duplicate mode', () => {
      const modeId = ctx.graph.createMode(collectionId, modeName, sourceModeId)
      if (modeId) refreshVariables(collectionScope(collectionId))
      return modeId
    })
  }

  /**
   * Sets one mode's value. Calls that share a `coalesceKey`, such as the steps of one color picker
   * drag, undo together.
   */
  function updateVariableValue(
    id: string,
    modeId: string,
    value: VariableValue,
    coalesceKey?: string
  ) {
    const variable = ctx.graph.variables.get(id)
    if (!variable) return
    const previous = modeEntry(variable, modeId)
    const next: ModeEntry = {
      value: structuredClone(value),
      expression: tokenExpressionForValue(previous.expression, value)
    }
    record(
      'Update variable value',
      () => {
        const target = changingVariable(id)
        if (target) setModeEntry(target, modeId, next)
        refreshVariables({ variables: [id] })
      },
      coalesceKey
    )
  }

  /**
   * Write CSS for one mode in one undo step: arithmetic a formula computes becomes the mode's
   * value, and anything else its CSS expression (`tokenCSSValue`). Gives what it became.
   */
  function setVariableCSS(id: string, modeId: string, css: string) {
    const variable = ctx.graph.variables.get(id)
    const result = variable && tokenCSSValue(ctx.graph, id, modeId, css)
    if (!variable || !result) return undefined
    const next: ModeEntry =
      result.kind === 'formula'
        ? { value: result.value, expression: undefined }
        : { value: modeEntry(variable, modeId).value, expression: result.expression }
    record('Update variable value', () => {
      const target = changingVariable(id)
      if (target) setModeEntry(target, modeId, next)
      refreshVariables({ variables: [id] })
    })
    return result.kind
  }

  /** Change token fields in one undo step; a field set to `undefined` is cleared. */
  function updateVariableToken(id: string, patch: Partial<VariableTokenFields>) {
    const variable = ctx.graph.variables.get(id)
    if (!variable) return
    record('Update variable token', () => {
      const target = changingVariable(id)
      if (!target) return
      const { description, ...fields } = structuredClone(patch)
      // A cleared field is removed, not kept as a key set to `undefined`.
      for (const key of Object.keys(fields) as Array<keyof typeof fields>) {
        if (fields[key] === undefined) Reflect.deleteProperty(target, key)
      }
      Object.assign(
        target,
        omitBy(fields, (value) => value === undefined)
      )
      // Every variable has a description; clearing it leaves an empty one.
      if ('description' in patch) target.description = description ?? ''
    })
    ctx.requestRefresh()
  }

  /** The selector or query a mode applies under; an empty condition restores the default. */
  function setModeCondition(collectionId: string, modeId: string, condition: string | undefined) {
    const mode = ctx.graph.variableCollections
      .get(collectionId)
      ?.modes.find((candidate) => candidate.modeId === modeId)
    if (!mode) return
    const previous = mode.condition
    const next = condition?.trim() || undefined
    if (next === previous) return
    record('Set mode condition', () => {
      const target = changingCollection(collectionId)?.modes.find(
        (candidate) => candidate.modeId === modeId
      )
      if (target) target.condition = next
    })
    ctx.requestRefresh()
  }

  /**
   * Name the attribute manual modes are switched by; an empty name restores the default, and a
   * name no stylesheet can select on leaves the current one.
   */
  function setModeAttribute(collectionId: string, name: string | undefined) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    const previous = collection.modeAttribute
    const next = name?.trim() || undefined
    if (next === previous || (next !== undefined && !isModeAttributeName(next))) return
    record('Set mode attribute', () => {
      const target = changingCollection(collectionId)
      if (target) target.modeAttribute = next
    })
    ctx.requestRefresh()
  }

  return {
    refreshVariables,
    setVariableCSS,
    updateVariableToken,
    setModeCondition,
    duplicateVariable,
    setVariableOrder,
    setModeAttribute,
    getVariablesByType,
    getVariable,
    resolveColorVariable,
    resolveNumberVariable,
    getVariablesForCollection,
    getCollection,
    getCollections,
    getCollectionCount,
    getVariableCount,
    renameCollection,
    addCollection,
    removeCollection,
    addVariable,
    removeVariable,
    renameVariable,
    updateVariableValue,
    addMode,
    removeMode,
    renameMode,
    setDefaultMode,
    duplicateMode
  }
}
