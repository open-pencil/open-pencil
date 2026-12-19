import type { ProjectionServices, SceneGraphToDesignOptions } from '#dom-css/export/projection'
import { drawnWhenSupported } from '#dom-css/supports'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { isEmptyObject, isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { findLayerByPath } from '@open-pencil/scene-graph/behaviours'

import { behaviourTransitionCSS, transitionDeclarations } from '../transition'
import { variantConditions } from './conditions'
import {
  allElements,
  elementPath,
  layersByKey,
  mergeVariant,
  projectVariant,
  stateElement,
  type VariantLayer
} from './layers'
import type { StateCondition, StateElement, StateRule, StateStyles } from './types'

/** Declarations `drawn` sets differently from `base`, with `unset` for ones it drops. */
export function difference(
  base: DesignStyleDeclaration,
  drawn: DesignStyleDeclaration
): DesignStyleDeclaration {
  const changed: DesignStyleDeclaration = {}
  for (const [property, value] of Object.entries(drawn))
    if (base[property] !== value) changed[property] = value
  for (const property of Object.keys(base))
    if (!(property in drawn)) changed[property] = drawnWhenSupported(property, drawn) ?? 'unset'
  return changed
}

/**
 * What a variant changes on a layer: what it draws differently, showing a layer hidden at
 * rest again, or hiding a layer it doesn't draw.
 */
function variantStyle(
  element: StateElement,
  layer: VariantLayer | undefined,
  hiddenAtRest: boolean
): DesignStyleDeclaration {
  if (!layer) return hiddenAtRest ? {} : { display: 'none' }
  const drawn = layer.element.inlineStyle ?? {}
  if (!hiddenAtRest) return difference(element.base, drawn)
  const display = Object.hasOwn(drawn, 'display') ? drawn.display : 'revert'
  return difference(element.base, { ...drawn, display })
}

/** The value a variant draws a property with on a layer: its own, or none where it lacks it. */
function drawnValue(
  element: StateElement,
  layer: VariantLayer | undefined,
  property: string,
  hiddenAtRest: boolean
): string {
  if (!layer) return property === 'display' ? 'none' : (element.base[property] ?? 'unset')
  const drawn = layer.element.inlineStyle ?? {}
  if (Object.hasOwn(drawn, property)) return drawn[property] ?? 'unset'
  if (property === 'display' && hiddenAtRest) return 'revert'
  return drawnWhenSupported(property, drawn) ?? 'unset'
}

/**
 * Makes each variant draw a layer as its own design does where a rule for fewer conditions
 * also matches it. A rule for small buttons also matches the small, pressed one, so whatever
 * it sets that the pressed one draws otherwise, such as words only small rest buttons show,
 * the pressed one sets back, as a rule with more conditions, which wins.
 */
function settleCombined(
  element: StateElement,
  variants: readonly { conditions: StateCondition[]; layers: Map<string, VariantLayer> }[],
  hiddenAtRest: boolean
): void {
  for (const variant of variants) {
    const own = element.rules.find((rule) => isEqual(rule.conditions, variant.conditions))
    const fix: DesignStyleDeclaration = {}
    for (const rule of element.rules) {
      if (!isPartOf(rule.conditions, variant.conditions)) continue
      for (const property of Object.keys(rule.style)) {
        if (own && Object.hasOwn(own.style, property)) continue
        const layer = variant.layers.get(element.key)
        fix[property] = drawnValue(element, layer, property, hiddenAtRest)
      }
    }
    if (isEmptyObject(fix)) continue
    if (own) own.style = { ...own.style, ...fix }
    else element.rules.push({ conditions: variant.conditions, style: fix })
  }
}

const isPartOf = (part: StateCondition[], whole: StateCondition[]) =>
  part.length < whole.length &&
  part.every((condition) => whole.some((other) => isEqual(condition, other)))

/**
 * Drops what a combined variant repeats. A rule for checked + hover also gets the rules for
 * checked and for hover, so a declaration both of those already give with the same value
 * goes; one where they disagree or say nothing stays. Rules left empty go.
 */
function pruneCombined(rules: StateRule[]): StateRule[] {
  return rules.flatMap((rule) => {
    const parts = rules.filter((other) => isPartOf(other.conditions, rule.conditions))
    const repeated = (property: string, value: string) => {
      const given = parts.filter((part) => property in part.style)
      return given.length > 0 && given.every((part) => part.style[property] === value)
    }
    const style = Object.fromEntries(
      Object.entries(rule.style).filter(([property, value]) => !repeated(property, value))
    )
    return isEmptyObject(style) ? [] : [{ ...rule, style }]
  })
}

/**
 * The variants a layer draws: a set's components, or any other layer, such as a standalone
 * component or a frame exported as a component, which is its own only variant.
 */
export function ownerVariants(graph: SceneGraph, owner: SceneNode): SceneNode[] {
  if (owner.type !== 'COMPONENT_SET') return [owner]
  return graph.getChildren(owner.id).filter((child) => child.type === 'COMPONENT')
}

export interface StateStylesOptions
  extends
    ProjectionServices,
    Pick<SceneGraphToDesignOptions, 'ownStackingContexts' | 'plainShadowLayers'> {
  /**
   * Draws only the variants shown while this condition holds, as though it always did: an
   * overlay's content, which shows only while open.
   */
  holding?: StateCondition
}

/** The conditions of the variants shown while `holding` holds, without it; null for the others. */
function holdingConditions(
  conditionsOf: (variant: SceneNode) => StateCondition[] | null,
  holding: StateCondition | undefined
): (variant: SceneNode) => StateCondition[] | null {
  if (!holding) return conditionsOf
  return (variant) => {
    const conditions = conditionsOf(variant)
    if (!conditions?.some((condition) => isEqual(condition, holding))) return null
    return conditions.filter((condition) => !isEqual(condition, holding))
  }
}

/**
 * A component set's variants as one markup tree with a rest style per layer and a rule per
 * variant holding only what that variant changes, under the conditions that show it. Layers
 * only some variants draw stay in the tree, hidden where absent.
 *
 * `null` when no variant shows the rest state, since every look then depends on a condition.
 */
export function stateStyles(
  graph: SceneGraph,
  set: SceneNode,
  options: StateStylesOptions = {}
): StateStyles | null {
  const conditionsOf = holdingConditions(variantConditions(graph, set), options.holding)
  const variants = ownerVariants(graph, set)
    .filter((variant) => variant.visible)
    .flatMap((variant) => {
      const conditions = conditionsOf(variant)
      const root = conditions && projectVariant(graph, variant, options)
      return conditions && root ? [{ id: variant.id, conditions, root }] : []
    })
  const rest = variants.find((variant) => variant.conditions.length === 0)
  if (!rest) return null
  const others = variants.filter((variant) => variant !== rest)

  const root = stateElement(rest.root)
  const hiddenAtRest = new Set<StateElement>()
  for (const variant of others) mergeVariant(root, variant.root, hiddenAtRest)

  const elements = allElements(root)
  const drawn = others.map((variant) => ({
    conditions: variant.conditions,
    layers: layersByKey(variant.root)
  }))
  for (const variant of drawn) {
    for (const element of elements) {
      const layer = variant.layers.get(element.key)
      const style = variantStyle(element, layer, hiddenAtRest.has(element))
      if (!isEmptyObject(style)) element.rules.push({ conditions: variant.conditions, style })
    }
  }
  for (const element of elements) {
    settleCombined(element, drawn, hiddenAtRest.has(element))
    element.rules = pruneCombined(element.rules)
  }
  // The component's transition eases every layer a state changes into its new look.
  const transition = behaviourTransitionCSS(graph, set)
  if (transition) {
    const declarations = transitionDeclarations(transition)
    for (const element of elements)
      if (element.rules.length > 0) element.base = { ...element.base, ...declarations }
  }
  return { name: set.name, restId: rest.id, root }
}

/** The layer of the rest variant an element of the merged markup draws, if it has one. */
export function restLayerOf(
  graph: SceneGraph,
  styles: StateStyles,
  element: StateElement
): string | undefined {
  return findLayerByPath(graph, styles.restId, elementPath(element))?.id
}
