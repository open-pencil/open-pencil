// What an instance's copy keeps through a sync: the fields it, or an instance around it, overrides.
import { isEmptyObject } from 'es-toolkit/predicate'

import { FACE_KEYS } from '../shared-styles'
import type { SceneNode } from '../types'
import { effectBindingTarget, paintBindingTarget } from '../variables/fields'
import { ownsFillField } from './main-component'
import { bindingOverrideField, claimsEveryBinding, overriddenBindingField } from './overrides'

/** Protection for a copy that keeps nothing of its own. */
export const NOTHING_PROTECTED = (_field: string): boolean => false

export function bindingProtection(scopes: ReadonlySet<string>[]): (field: string) => boolean {
  const fields = new Set<string>()
  for (const scope of scopes) {
    const every = claimsEveryBinding(scope)
    for (const field of scope) {
      if (field !== 'boundVariables' || every) fields.add(field)
    }
  }
  return (field) => {
    if (fields.has(field)) return true
    // Paints and effects an instance set itself own their bindings too, bound or not.
    const binding = overriddenBindingField(field)
    if (binding === null) return false
    const paint = paintBindingTarget(binding)
    if (paint) return fields.has(paint.list)
    return fields.has('effects') && effectBindingTarget(binding) !== null
  }
}

function isUnbound(node: SceneNode): boolean {
  return isEmptyObject(node.boundVariables) && isEmptyObject(node.variableBindingScales)
}

export function syncBindingFields(
  target: SceneNode,
  source: SceneNode,
  updates: Partial<SceneNode>,
  protectedField: (field: string) => boolean
): void {
  if (protectedField('boundVariables') || (isUnbound(source) && isUnbound(target))) {
    return
  }
  const bindings = { ...source.boundVariables }
  const scales = { ...source.variableBindingScales }
  for (const field of new Set([
    ...Object.keys(source.boundVariables),
    ...Object.keys(target.boundVariables),
    ...Object.keys(target.variableBindingScales)
  ])) {
    if (!protectedField(bindingOverrideField(field))) continue
    if (!Object.hasOwn(target.boundVariables, field)) Reflect.deleteProperty(bindings, field)
    else bindings[field] = target.boundVariables[field]
    if (target.variableBindingScales[field] === undefined) Reflect.deleteProperty(scales, field)
    else scales[field] = target.variableBindingScales[field]
  }
  updates.boundVariables = bindings
  updates.variableBindingScales = scales
}

function keepsBinding(
  node: SceneNode,
  key: string,
  protectedField: (field: string) => boolean
): boolean {
  return (
    key in node.boundVariables &&
    (protectedField('boundVariables') || protectedField(bindingOverrideField(key)))
  )
}

export function isProtectedSyncField(
  node: SceneNode,
  key: string,
  protectedField: (field: string) => boolean
): boolean {
  // A bound font style gives the weight and slant too.
  const givesStyle = key === 'fontWeight' || key === 'italic'
  return (
    protectedField(key) ||
    keepsBinding(node, key, protectedField) ||
    (givesStyle && keepsBinding(node, 'fontStyle', protectedField))
  )
}

/**
 * The fields a copy keeps through a sync: those its owner overrides at its path, the bindings
 * they claim, a paint's style and bindings when the paints are overridden, and the face name
 * when its family, weight, or slant is.
 */
export function copyProtection(
  overridden: ReadonlyMap<string, unknown> | ReadonlySet<string>
): (field: string) => boolean {
  if (overridden.size === 0) return NOTHING_PROTECTED
  const fields = new Set(overridden.keys())
  const protectedField = bindingProtection([fields])
  // The face name goes with the family, weight, and slant it names, which builds before it was
  // synced recorded without it.
  const ownsFace = FACE_KEYS.some((key) => fields.has(key))
  return (field: string) =>
    protectedField(field) || ownsFillField(fields, field) || (field === 'fontStyle' && ownsFace)
}
