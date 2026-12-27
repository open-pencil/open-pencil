import type { ComponentPropertyDefinition, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { buildVariantName } from '@open-pencil/scene-graph/variant-name'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordFieldEdits } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import {
  collectVariantOptions,
  getComponentSet,
  getComponentSetVariants,
  getDefaultVariantForComponentSet,
  getVariantDefinitions
} from './model'
import { buildSavedVariants } from './saved'

/** A component set's property definitions and its variants' values and names, for undo. */
export type VariantSnapshot = {
  definitions: ComponentPropertyDefinition[]
  variants: Map<string, Pick<SceneNode, 'componentPropertyValues' | 'name'>>
}

/**
 * An edit reaches every variant the set saves, so the ones not built yet are built first.
 * Returns false, and the edit does not go ahead, when one of them cannot be built. A variant
 * that is not editable throws, and the variants built for the edit are removed again.
 */
export function prepareComponentSetEdit(ctx: EditorContext, componentSetId: string): boolean {
  assertNodeEditable(ctx.graph, componentSetId)
  const assertVariantsEditable = () => {
    for (const variant of getComponentSetVariants(ctx.graph, componentSetId)) {
      assertNodeEditable(ctx.graph, variant.id)
    }
  }
  if (!buildSavedVariants(ctx.graph, componentSetId, assertVariantsEditable)) {
    return false
  }
  assertVariantsEditable()
  return true
}

export function captureVariantSnapshot(
  ctx: EditorContext,
  componentSetId: string
): VariantSnapshot | null {
  const componentSet = getComponentSet(ctx.graph, componentSetId)
  if (!componentSet) return null
  return {
    definitions: structuredClone(componentSet.componentPropertyDefinitions),
    variants: new Map(
      getComponentSetVariants(ctx.graph, componentSetId).map((variant) => [
        variant.id,
        {
          componentPropertyValues: structuredClone(variant.componentPropertyValues),
          name: variant.name
        }
      ])
    )
  }
}

/** Records a variant edit already made, given the set and its variants as they were before it. */
export function recordSnapshotChange(
  ctx: EditorContext,
  componentSetId: string,
  label: string,
  before: VariantSnapshot
): void {
  recordFieldEdits(ctx, { label }, [
    { id: componentSetId, before: { componentPropertyDefinitions: before.definitions } },
    ...[...before.variants].map(([id, fields]) => ({ id, before: fields }))
  ])
  ctx.requestRender()
}

export function updateVariantName(
  graph: SceneGraph,
  componentSetId: string,
  variant: SceneNode
): void {
  const values = Object.fromEntries(
    getVariantDefinitions(graph, componentSetId).map((definition) => [
      definition.name,
      variant.componentPropertyValues[definition.name] ?? ''
    ])
  )
  if (Object.keys(values).length) graph.updateNode(variant.id, { name: buildVariantName(values) })
}

/**
 * Adds the values variants use to each axis's list. The panel keeps values no variant uses yet;
 * `dropUnused` drops them and falls back to the default variant's value, as Figma does when a
 * script renames a variant.
 */
export function refreshVariantOptions(
  graph: SceneGraph,
  componentSetId: string,
  { dropUnused = false }: { dropUnused?: boolean } = {}
): void {
  const componentSet = getComponentSet(graph, componentSetId)
  if (!componentSet) return
  const collected = collectVariantOptions(graph, componentSetId)
  const fallback = getDefaultVariantForComponentSet(graph, componentSetId)
  const definitions = componentSet.componentPropertyDefinitions.map((definition) => {
    if (definition.type !== 'VARIANT') return definition
    const present = collected.get(definition.name) ?? new Set<string>()
    const kept = (definition.variantOptions ?? []).filter(
      (value) => !dropUnused || present.has(value)
    )
    const options = [...kept, ...[...present].filter((value) => !kept.includes(value))]
    const replacement = dropUnused ? fallback?.componentPropertyValues[definition.name] : undefined
    const defaultValue = options.includes(definition.defaultValue)
      ? definition.defaultValue
      : (replacement ?? options.at(0) ?? '')
    return { ...definition, defaultValue, variantOptions: options }
  })
  graph.updateNode(componentSetId, {
    componentPropertyDefinitions: definitions
  })
}

/** Set a variant's property values and rename it to match. */
export function setVariantValues(
  graph: SceneGraph,
  componentSetId: string,
  variantId: string,
  componentPropertyValues: Record<string, string>
): void {
  graph.updateNode(variantId, { componentPropertyValues })
  const updated = graph.getNode(variantId)
  if (updated) updateVariantName(graph, componentSetId, updated)
}
