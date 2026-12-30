import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import {
  isHiddenFromPublishing,
  isLibraryCollection,
  isLibraryVariable,
  VARIABLE_SCOPES,
  type CodeSyntaxPlatform,
  type SceneGraph,
  type Variable,
  type VariableCollection,
  type VariableScope,
  type VariableType,
  type VariableValue
} from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { everyVariableIdOf, updateTokenExpression } from '@open-pencil/scene-graph/variables'

import { installPluginDataMethods, PluginDataMembers } from '#core/figma-api/plugin-data'
import { parseFigma } from '#core/figma-api/validation'
import { reconcileVariableLayouts } from '#core/layout/variables'

import {
  figmaLiteral,
  figmaVariableValue,
  storedVariableValue,
  type FigmaVariableValue
} from './values'

/** Scopes as Figma's plugin API names them; the file calls a stroke colour scope `STROKE`. */
export type FigmaVariableScope =
  | Exclude<VariableScope, 'STROKE' | 'FONT_VARIATIONS' | 'TRANSFORM'>
  | 'STROKE_COLOR'

/** The plugin API lists no font variation or transform scope, so those stay unread. */
function figmaScope(scope: VariableScope): FigmaVariableScope[] {
  if (scope === 'STROKE') return ['STROKE_COLOR']
  if (scope === 'FONT_VARIATIONS' || scope === 'TRANSFORM') return []
  return [scope]
}

function documentScope(scope: FigmaVariableScope): VariableScope {
  if (scope === 'STROKE_COLOR') return 'STROKE'
  if (!(VARIABLE_SCOPES as readonly string[]).includes(scope)) {
    throw new Error(`in set_scopes: OpenPencil does not support the ${scope as string} scope`)
  }
  return scope
}

/** Figma refuses empty names and names with `.`, `{` or `}`, which its references reserve. */
const RESERVED_NAME_CHARACTERS = /[.{}]/

/** Figma's checks for a variable name: not empty, not reserved, not taken in the collection. */
export function assertVariableName(
  graph: SceneGraph,
  method: string,
  name: string,
  collectionId: string,
  self?: string
): void {
  if (name === '') throw new Error(`in ${method}: name cannot be empty`)
  if (RESERVED_NAME_CHARACTERS.test(name)) throw new Error(`in ${method}: invalid variable name`)
  const taken = graph.variableCollections
    .get(collectionId)
    ?.variableIds.some((id) => id !== self && graph.variables.get(id)?.name === name)
  if (taken) throw new Error(`in ${method}: duplicate variable name`)
}

/** Figma's plugin API refuses every edit to a library's variable or collection the file uses. */
export function assertLocal(method: string, kind: string, library: boolean): void {
  if (library) {
    throw new Error(`in ${method}: Cannot edit a remote ${kind}`)
  }
}

/** Stores one mode's value and shows it on the layers that use the variable. */
export function writeVariableValue(
  graph: SceneGraph,
  variable: Variable,
  modeId: string,
  value: VariableValue
): void {
  graph.willChangeVariable(variable.id)
  variable.valuesByMode[modeId] = structuredClone(value)
  updateTokenExpression(variable, modeId, value)
  reconcileVariableLayouts(graph, { variables: [variable.id] })
}

type PluginDataRecord = Pick<Variable, 'pluginData'>

const { token, modeConditions, modeAttribute, libraryModes } = OPEN_PENCIL_PLUGIN_DATA

/** What a `.fig` keeps about variables and collections as plugin data, written anew on each save. */
const RECORD_KEYS = [token, modeConditions, modeAttribute, libraryModes].map(({ key }) => key)

/** Installs plugin data on a handle whose record `changing` reports as about to change. */
function installRecordPluginData<T extends object>(
  prototype: T,
  record: (target: T) => PluginDataRecord,
  changing: (target: T, method: string) => PluginDataRecord
): void {
  installPluginDataMethods(prototype, {
    reserved: RECORD_KEYS,
    read: (target) => record(target).pluginData ?? [],
    write: (target, entries, method) => {
      const changed = changing(target, method)
      if (entries.length > 0) changed.pluginData = entries
      else delete changed.pluginData
    }
  })
}

/** A variable as Figma's plugin API hands it out, reading and writing the document's. */
export class FigmaVariable extends PluginDataMembers {
  readonly id: string
  readonly #graph: SceneGraph

  static {
    installRecordPluginData(
      this.prototype,
      (variable) => variable.#variable,
      (variable, method) => variable.#changing(method)
    )
  }

  constructor(graph: SceneGraph, id: string) {
    super()
    this.#graph = graph
    this.id = id
  }

  /** Figma throws on reading this of a deleted variable, though it still reads its other fields. */
  get remote(): boolean {
    const variable = this.#variable
    if (variable.deleted) {
      throw new Error(`Variable ${this.id} has been removed`)
    }
    return isLibraryVariable(variable)
  }

  get #variable(): Variable {
    const variable = this.#graph.variables.get(this.id)
    if (!variable) throw new Error(`Variable ${this.id} has been removed`)
    return variable
  }

  #editable(method: string): Variable {
    const variable = this.#variable
    assertLocal(method, 'variable', isLibraryVariable(variable))
    return variable
  }

  /** The variable, reported to the graph as about to change. */
  #changing(method: string): Variable {
    const variable = this.#editable(method)
    this.#graph.willChangeVariable(variable.id)
    return variable
  }

  get name(): string {
    return this.#variable.name
  }

  set name(name: string) {
    const variable = this.#editable('set_name')
    assertVariableName(this.#graph, 'set_name', name, variable.collectionId, variable.id)
    this.#changing('set_name').name = name
  }

  get description(): string {
    return this.#variable.description
  }

  set description(description: string) {
    this.#changing('set_description').description = description
  }

  get hiddenFromPublishing(): boolean {
    return isHiddenFromPublishing(this.#variable)
  }

  set hiddenFromPublishing(hidden: boolean) {
    this.#changing('set_hiddenFromPublishing').hiddenFromPublishing = hidden
  }

  get variableCollectionId(): string {
    return this.#variable.collectionId
  }

  get key(): string {
    return this.#variable.key ?? ''
  }

  get resolvedType(): VariableType {
    return this.#variable.type
  }

  get valuesByMode(): Record<string, FigmaVariableValue> {
    const variable = this.#variable
    return Object.fromEntries(
      Object.keys(variable.valuesByMode).map((modeId) => [
        modeId,
        figmaVariableValue(this.#graph, variable, modeId)
      ])
    )
  }

  get scopes(): FigmaVariableScope[] {
    return (this.#variable.scopes ?? ['ALL_SCOPES']).flatMap(figmaScope)
  }

  /** Scopes the plugin API cannot name stay, as the script never saw them. */
  set scopes(scopes: FigmaVariableScope[]) {
    const variable = this.#changing('set_scopes')
    if (scopes.includes('ALL_SCOPES')) {
      delete variable.scopes
      return
    }
    const unnamed = (variable.scopes ?? []).filter((scope) => figmaScope(scope).length === 0)
    variable.scopes = uniq([...scopes.map(documentScope), ...unnamed])
  }

  get codeSyntax(): Partial<Record<CodeSyntaxPlatform, string>> {
    return { ...this.#variable.codeSyntax }
  }

  setVariableCodeSyntax(platform: CodeSyntaxPlatform, value: string): void {
    const variable = this.#changing('setVariableCodeSyntax')
    variable.codeSyntax = { ...variable.codeSyntax, [platform]: value }
  }

  removeVariableCodeSyntax(platform: CodeSyntaxPlatform): void {
    const variable = this.#changing('removeVariableCodeSyntax')
    const { [platform]: _removed, ...rest } = variable.codeSyntax ?? {}
    variable.codeSyntax = rest
  }

  /** Sets one mode's value; a reference that would make the variable read itself is ignored. */
  setValueForMode(modeId: string, newValue: FigmaVariableValue): void {
    const variable = this.#editable('setValueForMode')
    const value = storedVariableValue(this.#graph, variable, modeId, newValue)
    if (value !== null) writeVariableValue(this.#graph, variable, modeId, value)
  }

  /** The value the variable gives `consumer`, in the modes that layer resolves. */
  resolveForConsumer(consumer: { readonly id: string }): {
    value: FigmaVariableValue
    resolvedType: VariableType
  } {
    const variable = this.#variable
    const value = this.#graph.resolveVariableForNode(consumer.id, variable.id)
    if (value !== undefined) {
      return {
        value: figmaLiteral(value),
        resolvedType: variable.type
      }
    }
    const modeId = this.#graph.getNodeVariableModeId(consumer.id, variable.collectionId)
    return { value: figmaVariableValue(this.#graph, variable, modeId), resolvedType: variable.type }
  }

  remove(): void {
    this.#graph.deleteVariable(this.#editable('remove').id)
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      resolvedType: this.resolvedType,
      variableCollectionId: this.variableCollectionId,
      valuesByMode: this.valuesByMode
    }
  }
}

/** A variable collection as Figma's plugin API hands it out. */
export class FigmaVariableCollection extends PluginDataMembers {
  readonly id: string
  readonly isExtension = false
  readonly #graph: SceneGraph

  static {
    installRecordPluginData(
      this.prototype,
      (collection) => collection.#collection,
      (collection, method) => collection.#changing(method)
    )
  }

  constructor(graph: SceneGraph, id: string) {
    super()
    this.#graph = graph
    this.id = id
  }

  get #collection(): VariableCollection {
    const collection = this.#graph.variableCollections.get(this.id)
    if (!collection) throw new Error(`Variable collection ${this.id} has been removed`)
    return collection
  }

  /** Figma throws on reading this of a deleted collection, as of a deleted variable. */
  get remote(): boolean {
    const collection = this.#collection
    if (collection.deleted) {
      throw new Error(`Variable collection ${this.id} has been removed`)
    }
    return isLibraryCollection(collection)
  }

  #editable(method: string): VariableCollection {
    const collection = this.#collection
    assertLocal(method, 'variable collection', isLibraryCollection(collection))
    return collection
  }

  /** The collection, reported to the graph as about to change. */
  #changing(method: string): VariableCollection {
    const collection = this.#editable(method)
    this.#graph.willChangeCollection(collection.id)
    return collection
  }

  get name(): string {
    return this.#collection.name
  }

  set name(name: string) {
    this.#changing('set_name').name = name
  }

  get hiddenFromPublishing(): boolean {
    return this.#collection.hiddenFromPublishing ?? false
  }

  set hiddenFromPublishing(value: boolean) {
    const property = 'hiddenFromPublishing'
    const hidden = parseFigma(v.boolean(), value, `set_${property}`, property)
    const collection = this.#changing(`set_${property}`)
    if (hidden) collection.hiddenFromPublishing = true
    else delete collection.hiddenFromPublishing
  }

  get modes(): Array<{ modeId: string; name: string }> {
    return this.#collection.modes.map(({ modeId, name }) => ({ modeId, name }))
  }

  get defaultModeId(): string {
    return this.#collection.defaultModeId
  }

  get variableIds(): string[] {
    return [...this.#collection.variableIds]
  }

  get key(): string {
    return this.#collection.key ?? ''
  }

  /** Adds a mode that starts with every variable's default-mode value, as Figma does. */
  addMode(name: string): string {
    const modeId = this.#graph.createMode(this.#editable('addMode').id, name)
    if (modeId === undefined) throw new Error('in addMode: Could not find variable collection')
    return modeId
  }

  renameMode(modeId: string, newName: string): void {
    const collection = this.#editable('renameMode')
    if (!collection.modes.some((mode) => mode.modeId === modeId))
      throw new Error('in renameMode: Could not find mode')
    this.#graph.renameMode(collection.id, modeId, newName)
  }

  /** Removes a mode; removing the default makes the next mode the default, as in Figma. */
  removeMode(modeId: string): void {
    const collection = this.#editable('removeMode')
    if (!collection.modes.some((mode) => mode.modeId === modeId))
      throw new Error('in removeMode: Could not find mode')
    this.#graph.removeMode(collection.id, modeId)
    reconcileVariableLayouts(this.#graph, {
      variables: everyVariableIdOf(this.#graph, collection.id)
    })
  }

  remove(): void {
    this.#graph.deleteCollection(this.#editable('remove').id)
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      modes: this.modes,
      defaultModeId: this.defaultModeId,
      variableIds: this.variableIds
    }
  }
}
