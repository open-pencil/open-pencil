import { uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import {
  TEXT_BINDABLE_FIELDS,
  type Effect,
  type SceneGraph,
  type SceneNode,
  type TextBindableField,
  type Variable,
  type VariableType
} from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { STROKE_WEIGHT_SIDES } from '@open-pencil/scene-graph/strokes'
import {
  effectBindableProperties,
  effectBindingField,
  effectBindingTarget,
  effectBindingVariableType,
  adjustLayerForNewBinding,
  claimedSideFields,
  CORNER_RADIUS_SIDES,
  paintBindingTarget,
  sidesApartChanges,
  type EffectBindingProperty,
  type SidedField
} from '@open-pencil/scene-graph/variables'

import type { FigmaEffect, FigmaEffectBindings } from '#core/figma-api/effects'
import type { FigmaPaint } from '#core/figma-api/paints'
import type { FigmaShaderEffect } from '#core/figma-api/shaders'
import { reconcileVariableLayouts } from '#core/layout/variables'

import { variableAlias, type FigmaVariableAlias } from './values'

/**
 * The fields Figma's `setBoundVariable` takes, in the order its message lists them, with the
 * document field each one binds. Text style fields bind every character's style instead.
 */
const NODE_FIELDS = {
  height: 'height',
  width: 'width',
  characters: 'text',
  itemSpacing: 'itemSpacing',
  paddingLeft: 'paddingLeft',
  paddingRight: 'paddingRight',
  paddingTop: 'paddingTop',
  paddingBottom: 'paddingBottom',
  visible: 'visible',
  cornerRadius: 'cornerRadius',
  topLeftRadius: 'topLeftRadius',
  topRightRadius: 'topRightRadius',
  bottomLeftRadius: 'bottomLeftRadius',
  bottomRightRadius: 'bottomRightRadius',
  strokeWeight: 'strokeWeight',
  strokeTopWeight: 'borderTopWeight',
  strokeBottomWeight: 'borderBottomWeight',
  strokeLeftWeight: 'borderLeftWeight',
  strokeRightWeight: 'borderRightWeight',
  minWidth: 'minWidth',
  maxWidth: 'maxWidth',
  minHeight: 'minHeight',
  maxHeight: 'maxHeight',
  counterAxisSpacing: 'counterAxisSpacing',
  opacity: 'opacity',
  gridRowGap: 'gridRowGap',
  gridColumnGap: 'gridColumnGap'
} as const

export type FigmaBindableNodeField = keyof typeof NODE_FIELDS
export type FigmaBindableField = FigmaBindableNodeField | TextBindableField

const FIELD_NAMES = [...Object.keys(NODE_FIELDS), ...TEXT_BINDABLE_FIELDS]

/** The document fields Figma lists by their sides instead. */
const WHOLE_SIDED_FIELDS: ReadonlySet<string> = new Set(['cornerRadius', 'strokeWeight'])

/** Fields only an auto layout or grid container has; elsewhere Figma ignores the binding. */
const CONTAINER_FIELDS: ReadonlySet<string> = new Set([
  'itemSpacing',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'counterAxisSpacing',
  'gridRowGap',
  'gridColumnGap'
])

const CONTAINER_TYPES: ReadonlySet<string> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

/** The variable type each field takes from `setBoundVariable`, which is stricter than the panel. */
export function bindingVariableType(field: FigmaBindableField): VariableType {
  if (field === 'characters' || field === 'fontFamily' || field === 'fontStyle') return 'STRING'
  if (field === 'visible') return 'BOOLEAN'
  return 'FLOAT'
}

export function isTextBindableField(field: string): field is TextBindableField {
  return (TEXT_BINDABLE_FIELDS as readonly string[]).includes(field)
}

/** Figma's checks on a field name, in the order it makes them. */
export function assertBindableField(field: unknown): FigmaBindableField {
  if (field === 'fills' || field === 'strokes') {
    throw new Error(
      'in setBoundVariable: fills and strokes variable bindings must be set on paints directly'
    )
  }
  if (typeof field !== 'string' || !FIELD_NAMES.includes(field)) {
    throw new Error(
      'in setBoundVariable: Property "field" failed validation: Invalid option: expected one of ' +
        FIELD_NAMES.map((name) => `"${name}"`).join('|')
    )
  }
  return field as FigmaBindableField
}

/** The variable a `setBoundVariable` call names, by object or by id, checked against the field. */
export function bindingVariable(
  graph: SceneGraph,
  method: string,
  field: FigmaBindableField,
  variable: { readonly id: string } | string
): Variable {
  const id = typeof variable === 'string' ? variable : variable.id
  const found = graph.variables.get(id)
  if (!found) throw new Error(`in ${method}: Variable not found`)
  if (found.type !== bindingVariableType(field)) {
    throw new Error(
      `in ${method}: variable of resolved type '${found.type}' cannot be bound to '${field}'`
    )
  }
  return found
}

/** Whether the layer has the field at all; Figma ignores a binding to one it lacks. */
export function hasBindableField(node: SceneNode, field: FigmaBindableField): boolean {
  if (field === 'characters' || isTextBindableField(field)) return node.type === 'TEXT'
  if (CONTAINER_FIELDS.has(field)) return CONTAINER_TYPES.has(node.type)
  return true
}

/** The document fields a Figma field binds: a whole radius or stroke weight binds every side. */
function documentFields(field: FigmaBindableNodeField): readonly string[] {
  const sided = SIDED_FIELDS[field]
  return sided?.whole === field ? sided.sides : [NODE_FIELDS[field]]
}

/** The Figma fields that bind one value side by side, as `setBoundVariable` binds them. */
const SIDED_FIELDS: Partial<Record<FigmaBindableNodeField, SidedField>> = {
  cornerRadius: CORNER_RADIUS_SIDES,
  topLeftRadius: CORNER_RADIUS_SIDES,
  topRightRadius: CORNER_RADIUS_SIDES,
  bottomLeftRadius: CORNER_RADIUS_SIDES,
  bottomRightRadius: CORNER_RADIUS_SIDES,
  strokeWeight: STROKE_WEIGHT_SIDES,
  strokeTopWeight: STROKE_WEIGHT_SIDES,
  strokeBottomWeight: STROKE_WEIGHT_SIDES,
  strokeLeftWeight: STROKE_WEIGHT_SIDES,
  strokeRightWeight: STROKE_WEIGHT_SIDES
}

/** Draws the layer side by side before a script binds or unbinds one side, as Figma does. */
function setSidesApart(graph: SceneGraph, node: SceneNode, sided: SidedField): void {
  const changes = sidesApartChanges(node, sided)
  const claimed = claimedSideFields(graph, node, changes, sided)
  graph.updateNode(node.id, changes)
  recordInstanceOverride(graph, node.id, claimed)
}

/**
 * Binds or unbinds the document fields behind a Figma node field, then shows the variable's value
 * on the layer and lays out what it moves.
 */
export function setLayerBinding(
  graph: SceneGraph,
  node: SceneNode,
  field: FigmaBindableNodeField,
  variable: Variable | null
): void {
  const sided = SIDED_FIELDS[field]
  const whole = sided?.whole === field
  // Figma keeps the sides' own bindings when a script unbinds a whole radius or weight.
  if (whole && !variable) return
  // Binding one side draws the sides apart through `adjustLayerForNewBinding`; unbinding one does
  // too in Figma, and a binding of the whole value moves to the sides before they rebind.
  if (sided && (!variable || whole)) setSidesApart(graph, node, sided)
  for (const name of documentFields(field)) {
    if (variable) {
      graph.bindVariable(node.id, name, variable.id)
      adjustLayerForNewBinding(graph, node.id, name)
    } else {
      graph.unbindVariable(node.id, name)
    }
  }
  reconcileVariableLayouts(graph, { subtrees: [node.id] })
}

/** Text style fields a text layer itself can hold a binding for. */
const LAYER_TEXT_FIELDS: ReadonlySet<string> = new Set([
  'fontFamily',
  'fontSize',
  'letterSpacing',
  'lineHeight'
])

/**
 * Binds a text style field on the text layer: on text with no characters, as Figma keeps it for
 * the characters typed later, and on text one style covers, whose style wins while attached.
 * OpenPencil keeps only some of those fields on a layer.
 */
export function setLayerTextBinding(
  graph: SceneGraph,
  node: SceneNode,
  field: TextBindableField,
  variable: Variable | null
): void {
  if (!LAYER_TEXT_FIELDS.has(field)) {
    throw new Error(
      `in setBoundVariable: OpenPencil binds ${field} only on text that has characters`
    )
  }
  if (variable) graph.bindVariable(node.id, field, variable.id)
  else graph.unbindVariable(node.id, field)
  reconcileVariableLayouts(graph, { subtrees: [node.id] })
}

/** Whether a text layer itself can hold a binding of this text style field. */
export function isLayerTextField(field: string): boolean {
  return LAYER_TEXT_FIELDS.has(field)
}

const FIGMA_FIELD_BY_DOCUMENT_FIELD = new Map<string, string>(
  Object.entries(NODE_FIELDS)
    .filter(([figma]) => figma !== 'cornerRadius')
    .map(([figma, field]) => [field, figma])
)

/** The variable bound to each paint's colour, by paint index, for `fills` or `strokes`. */
export function paintBindings(node: SceneNode, key: 'fills' | 'strokes'): Map<number, string> {
  const bindings = new Map<number, string>()
  for (const [field, id] of Object.entries(node.boundVariables)) {
    const paint = paintBindingTarget(field)
    if (paint?.list === key) bindings.set(paint.index, id)
  }
  return bindings
}

/** The colour variable each paint's `boundVariables.color` names, by index, of those that exist. */
export function paintColorVariables(
  graph: SceneGraph,
  paints: readonly FigmaPaint[]
): Map<number, string> {
  const bound = new Map<number, string>()
  paints.forEach((paint, index) => {
    const id = 'boundVariables' in paint ? paint.boundVariables?.color?.id : undefined
    if (id && graph.variables.get(id)?.type === 'COLOR') bound.set(index, id)
  })
  return bound
}

/**
 * Binds each paint's colour to the variable its `boundVariables.color` names, as Figma does when
 * paints are set, and drops bindings of paints that no longer carry one.
 */
export function setPaintBindings(
  graph: SceneGraph,
  node: SceneNode,
  key: 'fills' | 'strokes',
  paints: readonly FigmaPaint[]
): void {
  const current = paintBindings(node, key)
  const wanted = paintColorVariables(graph, paints)
  for (const index of current.keys()) {
    if (!wanted.has(index)) graph.unbindVariable(node.id, `${key}/${index}/color`)
  }
  for (const [index, id] of wanted) {
    if (current.get(index) !== id) graph.bindVariable(node.id, `${key}/${index}/color`, id)
  }
  if (current.size > 0 || wanted.size > 0) reconcileVariableLayouts(graph, { subtrees: [node.id] })
}

/** The variables each effect's properties are bound to, by effect index. */
export function effectBindings(node: SceneNode): Map<number, FigmaEffectBindings> {
  const bindings = new Map<number, FigmaEffectBindings>()
  for (const [field, id] of Object.entries(node.boundVariables)) {
    const target = effectBindingTarget(field)
    if (!target) continue
    const effect = bindings.get(target.index) ?? {}
    effect[target.property] = variableAlias(id)
    bindings.set(target.index, effect)
  }
  return bindings
}

/**
 * Binds each effect's properties to the variables its `boundVariables` names, as Figma does when
 * effects are set, and drops bindings the effects no longer carry. A reference to a missing
 * variable, one of the wrong type, or a property the effect lacks binds nothing, and neither does
 * null, which holds the place of an effect the layer keeps but a script does not read. A reference
 * is a plain alias, yet a field keeps the constant of its `variable × number` binding in `replaced`
 * while its effect comes back, at any place, bound to the same variable with the same value there:
 * Figma reads a bound field from its variable, so only writing another number edits it.
 */
export function setEffectBindings(
  graph: SceneGraph,
  node: SceneNode,
  effects: readonly (FigmaEffect | FigmaShaderEffect | null)[],
  replaced: ReplacedEffects
): void {
  const current = new Map(
    Object.entries(node.boundVariables).filter(([field]) => effectBindingTarget(field))
  )
  const wanted = new Map<string, string>()
  effects.forEach((effect, index) => {
    // A Shader effect binds nothing.
    if (!effect || effect.type === 'SHADER') return
    const bound: FigmaEffectBindings = effect.boundVariables ?? {}
    for (const property of effectBindableProperties(effect.type)) {
      const id = bound[property]?.id
      if (id && graph.variables.get(id)?.type === effectBindingVariableType(property))
        wanted.set(effectBindingField(index, property), id)
    }
  })
  const kept = keptEffectConstants(node, wanted, replaced)
  for (const field of current.keys()) {
    if (!wanted.has(field)) graph.unbindVariable(node.id, field)
  }
  for (const [field, id] of wanted) {
    if (current.get(field) !== id || node.variableBindingScales[field] !== kept[field]) {
      graph.bindVariable(node.id, field, id)
    }
  }
  const scales = node.variableBindingScales
  if (Object.entries(kept).some(([field, constant]) => scales[field] !== constant)) {
    graph.updateNode(node.id, {
      variableBindingScales: { ...scales, ...kept }
    })
  }
  if (current.size > 0 || wanted.size > 0) reconcileVariableLayouts(graph, { subtrees: [node.id] })
}

type BoundEffect = { effect: Effect; variables: (string | undefined)[] }

function boundEffects(
  effects: readonly Effect[],
  variableAt: (field: string) => string | undefined
): BoundEffect[] {
  return effects.map((effect, index) => ({
    effect,
    variables: effectBindableProperties(effect.type).map((property) =>
      variableAt(effectBindingField(index, property))
    )
  }))
}

function sharesBoundValue(old: BoundEffect, next: BoundEffect): boolean {
  if (old.effect.type !== next.effect.type) {
    return false
  }
  return effectBindableProperties(next.effect.type).some(
    (property, at) =>
      old.variables[at] !== undefined &&
      old.variables[at] === next.variables[at] &&
      effectPropertyValue(old.effect, property) === effectPropertyValue(next.effect, property)
  )
}

function effectSources(
  replaced: readonly BoundEffect[],
  effects: readonly BoundEffect[]
): (number | null)[] {
  const claimed = new Set<number>()
  const claim = (index: number) => {
    claimed.add(index)
    return index
  }
  const unclaimed = (matches: (old: BoundEffect) => boolean) =>
    replaced.flatMap((old, at) => (!claimed.has(at) && matches(old) ? [at] : []))
  const twins = effects.map((effect) => {
    const twin = unclaimed((old) => isEqual(old, effect)).at(0)
    return twin === undefined ? null : claim(twin)
  })
  const sharing = effects.map((effect, index) => {
    if (twins[index] !== null) {
      return twins[index]
    }
    const candidates = unclaimed((old) => sharesBoundValue(old, effect))
    return candidates.length === 1 ? claim(candidates[0]) : null
  })
  const editedInPlace = (index: number) => index < replaced.length && !claimed.has(index)
  return sharing.map((source, index) => source ?? (editedInPlace(index) ? claim(index) : null))
}

export type ReplacedEffects = Pick<
  SceneNode,
  'effects' | 'boundVariables' | 'variableBindingScales'
>

function keptEffectConstants(
  node: SceneNode,
  wanted: ReadonlyMap<string, string>,
  replaced: ReplacedEffects
): Record<string, number> {
  const sources = effectSources(
    boundEffects(replaced.effects, (field) => replaced.boundVariables[field]),
    boundEffects(node.effects, (field) => wanted.get(field))
  )
  const kept: Record<string, number> = {}
  for (const [field, id] of wanted) {
    const target = effectBindingTarget(field)
    const source = target ? sources[target.index] : null
    if (!target || source === null) {
      continue
    }
    const before = effectBindingField(source, target.property)
    const constant = replaced.variableBindingScales[before]
    const value = effectPropertyValue(node.effects[target.index], target.property)
    const valueBefore = effectPropertyValue(replaced.effects[source], target.property)
    if (constant !== undefined && replaced.boundVariables[before] === id && value === valueBefore) {
      kept[field] = constant
    }
  }
  return kept
}

function effectPropertyValue(effect: Effect | undefined, property: EffectBindingProperty) {
  if (property === 'offsetX') {
    return effect?.offset.x
  }
  if (property === 'offsetY') {
    return effect?.offset.y
  }
  return effect?.[property]
}

/** Figma's order for a list of variables: by ID, each once. */
function byVariableId(ids: readonly string[]): FigmaVariableAlias[] {
  return uniq(ids)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map(variableAlias)
}

type FigmaBoundVariables = Record<string, FigmaVariableAlias | FigmaVariableAlias[]>

/**
 * A layer's bindings as Figma's `boundVariables` reads them: a reference per node field, a list
 * per text style field and per bound paint, one list of the variables its ranges' fills use, and
 * one list of every variable its effects use.
 */
export function figmaBoundVariables(node: SceneNode): FigmaBoundVariables {
  const result: FigmaBoundVariables = {}
  for (const [field, id] of Object.entries(node.boundVariables)) {
    const name = FIGMA_FIELD_BY_DOCUMENT_FIELD.get(field)
    if (name && !WHOLE_SIDED_FIELDS.has(field)) result[name] = variableAlias(id)
  }
  // Figma lists a whole radius or stroke weight by its sides; a file can bind it as one field.
  for (const { whole, sides } of [CORNER_RADIUS_SIDES, STROKE_WEIGHT_SIDES]) {
    const id = node.boundVariables[whole]
    if (!id) continue
    for (const side of sides) {
      const name = FIGMA_FIELD_BY_DOCUMENT_FIELD.get(side)
      if (name) result[name] ??= variableAlias(id)
    }
  }
  if (node.type === 'TEXT') {
    for (const field of TEXT_BINDABLE_FIELDS) {
      const ids = uniq([
        ...(node.boundVariables[field] ? [node.boundVariables[field]] : []),
        ...node.styleRuns.flatMap((run) => {
          const id = run.style.boundVariables?.[field]
          return id ? [id] : []
        })
      ])
      if (ids.length > 0) result[field] = ids.map(variableAlias)
    }
    // Figma lists the colour variables of the ranges' own fills once each, by variable.
    const rangeFillIds = node.styleRuns.flatMap((run) =>
      Object.entries(run.style.boundVariables ?? {})
        .filter(([field]) => paintBindingTarget(field)?.list === 'fills')
        .map(([, id]) => id)
    )
    if (rangeFillIds.length > 0) result.textRangeFills = byVariableId(rangeFillIds)
  }
  for (const key of ['fills', 'strokes'] as const) {
    const bindings = paintBindings(node, key)
    if (bindings.size === 0) continue
    result[key] = [...bindings.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, id]) => variableAlias(id))
  }
  const effectIds = Object.entries(node.boundVariables)
    .filter(([field]) => effectBindingTarget(field))
    .map(([, id]) => id)
  if (effectIds.length > 0) result.effects = byVariableId(effectIds)
  return result
}
