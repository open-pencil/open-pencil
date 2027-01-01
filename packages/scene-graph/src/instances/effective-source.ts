import { pick } from 'es-toolkit/object'

import { STYLE_REF_KEYS } from '../fields/styles'
import type { SceneGraph } from '../graph'
import { SHARED_STYLE_FIELDS } from '../shared-styles'
import { STROKE_WEIGHT_SIDES } from '../strokes'
import type { SceneNode } from '../types'
import { CORNER_RADIUS_SIDES } from '../variables/corners'
import { effectBindingTarget, paintBindingTarget } from '../variables/fields'
import { isSizeField, type SizeField } from '../variables/size'
import { swappedTemplateScopes } from './adopt'
import { sourceInTargetCoordinates } from './coordinates'
import { INSTANCE_ROOT_FOLLOWED_FIELDS, INSTANCE_SYNC_PROPS, type InstanceField } from './fields'
import { instanceMainComponent } from './main-component'
import { bindingOverrideField, claimsEveryBinding, overriddenBindingField } from './overrides'
import { bindingProtection } from './protection'

/** How far apart two sizes can be from scaling alone at the single precision `.fig` saves. */
const ROUNDOFF = 1e-6

function sameSize(a: number, b: number): boolean {
  return Math.abs(a - b) <= ROUNDOFF * Math.max(1, Math.abs(a), Math.abs(b))
}

function listOfBinding(field: string): 'fills' | 'strokes' | 'effects' | undefined {
  return paintBindingTarget(field)?.list ?? (effectBindingTarget(field) ? 'effects' : undefined)
}

const STYLED_LISTS = (['fill', 'stroke', 'effect', 'grid'] as const).map(
  (kind): readonly string[] => [...SHARED_STYLE_FIELDS[kind], STYLE_REF_KEYS[kind]]
)

function withBoundListsAndStyleGroups(handSet: ReadonlySet<string>): ReadonlySet<string> {
  const fields = new Set(handSet)
  for (const field of handSet) {
    const binding = overriddenBindingField(field)
    if (binding !== null) fields.add(listOfBinding(binding) ?? binding)
  }
  for (const list of STYLED_LISTS) {
    if (list.some((field) => fields.has(field))) {
      for (const field of list) fields.add(field)
    }
  }
  return fields
}

function handSetFields(
  template: readonly ReadonlySet<string>[],
  layer: SceneNode,
  shown: SceneNode,
  replacement: SceneNode
): ReadonlySet<string> {
  const bound = layer.boundVariables
  const claimed = template.some(claimsEveryBinding)
    ? Object.keys({ ...shown.boundVariables, ...replacement.boundVariables, ...bound })
    : Object.keys(bound).filter((field) => bound[field] !== shown.boundVariables[field])
  return withBoundListsAndStyleGroups(
    new Set([...template.flatMap((scope) => [...scope]), ...claimed.map(bindingOverrideField)])
  )
}

interface KeptOfLayer {
  value: (field: string) => boolean
  binding: (field: string) => boolean
}

function keptOfLayer(layer: SceneNode, handSet: ReadonlySet<string>): KeptOfLayer {
  const claims = bindingProtection([handSet])
  const claimsBinding = (field: string) => claims(bindingOverrideField(field))
  const value = (field: string) =>
    field in layer.boundVariables ? claimsBinding(field) : claims(field)
  return { value, binding: (field) => claimsBinding(field) || value(field) }
}

/**
 * Whether a swapped copy takes a size from the component it shows. Figma records no size for a
 * swap: a copy it left at the size of the layer it replaced stays there.
 */
function showsSizeOf(component: SceneNode, copy: SceneNode, field: SizeField): boolean {
  if (field in component.boundVariables) return true
  return sameSize(copy[field] / copy.componentScale, component[field] / component.componentScale)
}

const SIDES_SET_APART = [CORNER_RADIUS_SIDES.independent, STROKE_WEIGHT_SIDES.independent]

function mergedEntries<T>(
  base: Readonly<Record<string, T>>,
  own: Readonly<Record<string, T>>,
  isOwn: (key: string) => boolean
): Record<string, T> {
  return Object.fromEntries([
    ...Object.entries(base).filter(([key]) => !isOwn(key)),
    ...Object.entries(own).filter(([key]) => isOwn(key))
  ])
}

export function sourceWithEffectiveComponent(
  graph: SceneGraph,
  source: SceneNode,
  target: SceneNode,
  shownId: string | null
): SceneNode {
  if (source.type !== 'INSTANCE' || target.type !== 'INSTANCE') return source
  const original = instanceMainComponent(graph, source)
  const effective = instanceMainComponent(graph, { componentId: shownId })
  if (!original || !effective || original.id === effective.id) return source
  const handSet = handSetFields(swappedTemplateScopes(graph, target), source, original, effective)
  const kept = keptOfLayer(source, handSet)
  const replacement = sourceInTargetCoordinates(effective, source.componentScale, {
    ...target,
    ...pick(source, SIDES_SET_APART.filter(kept.value))
  })
  const followsReplacement = (field: InstanceField) =>
    !kept.value(field) && (!isSizeField(field) || showsSizeOf(effective, target, field))
  // Figma writes the modes a component sets on its instances too, so only the ones that differ
  // from it are the layer's own.
  const ownMode = (collection: string) =>
    source.variableModes[collection] !== original.variableModes[collection]
  return {
    ...source,
    ...pick(replacement, INSTANCE_ROOT_FOLLOWED_FIELDS),
    ...pick(replacement, INSTANCE_SYNC_PROPS.filter(followsReplacement)),
    name: handSet.has('name') ? source.name : target.name,
    boundVariables: mergedEntries(replacement.boundVariables, source.boundVariables, kept.binding),
    variableBindingScales: mergedEntries(
      replacement.variableBindingScales,
      source.variableBindingScales,
      kept.binding
    ),
    variableModes: mergedEntries(replacement.variableModes, source.variableModes, ownMode)
  }
}
