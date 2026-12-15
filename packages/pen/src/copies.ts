import { mapValues } from 'es-toolkit/object'

import type { PenNode, PenOverride } from './schema'

type Overrides = Record<string, PenOverride>

/** Two themes merged axis by axis, the one on top winning where both set an axis. */
function mergedTheme(base: PenOverride['theme'], over: PenOverride['theme']) {
  return base || over ? { ...base, ...over } : undefined
}

/**
 * Descendant overrides with `over` laid on `base` path by path. A property override merges field
 * by field into the one under it; a replacement, an override that names its `type`, takes its
 * path whole.
 */
export function mergeOverrides(
  base: Overrides | undefined,
  over: Overrides | undefined
): Overrides | undefined {
  if (!base || !over) return over ?? base
  const merged = { ...base }
  for (const [path, override] of Object.entries(over)) {
    const under = Object.hasOwn(merged, path) ? merged[path] : undefined
    merged[path] =
      under && !override.type
        ? { ...under, ...override, theme: mergedTheme(under.theme, override.theme) }
        : override
  }
  return merged
}

/** The overrides keyed under the layer `id`, by the rest of their key. */
function overridesUnder(overrides: Overrides, id: string): Overrides | undefined {
  const prefix = `${id}/`
  const under = Object.entries(overrides).filter(([path]) => path.startsWith(prefix))
  if (under.length === 0) return undefined
  return Object.fromEntries(under.map(([path, override]) => [path.slice(prefix.length), override]))
}

/** A new layer an override puts in, named under the use's ID like the copies around it. */
function newLayer(layer: PenNode, useId: string): PenNode {
  return {
    ...layer,
    id: `${useId}/${layer.id}`,
    descendants: scopedOverrides(layer.descendants, useId),
    children: layer.children?.map((child) => newLayer(child, useId))
  }
}

/**
 * Overrides a copy passes on to the instance it is, with the layers they put in named under the
 * use's ID at every depth, their own overrides included, so two uses never put in layers with
 * one ID.
 */
function scopedOverrides(overrides: Overrides | undefined, useId: string): Overrides | undefined {
  return (
    overrides &&
    mapValues(overrides, (override) => ({
      ...override,
      id: override.type && override.id ? `${useId}/${override.id}` : override.id,
      descendants: scopedOverrides(override.descendants, useId),
      children: override.children?.map((child) => newLayer(child, useId))
    }))
  )
}

function copyLayer(layer: PenNode, useId: string, overrides: Overrides): PenNode {
  const override = Object.hasOwn(overrides, layer.id) ? overrides[layer.id] : undefined
  if (override?.type) {
    return newLayer({ ...override, type: override.type, id: override.id ?? layer.id }, useId)
  }
  const { children, descendants, ...fields } = override ?? {}
  return {
    ...layer,
    ...fields,
    theme: mergedTheme(layer.theme, fields.theme),
    id: `${useId}/${layer.id}`,
    descendants: scopedOverrides(
      mergeOverrides(
        mergeOverrides(layer.descendants, descendants),
        overridesUnder(overrides, layer.id)
      ),
      useId
    ),
    children: children
      ? children.map((child) => newLayer(child, useId))
      : layer.children && copyLayers(layer.children, useId, overrides)
  }
}

/**
 * Copies of a component's layers for a use that is not an instance, as pen.dev draws them: each
 * named `<use>/<layer>` at every depth, with the use's overrides on it. An override's key names a
 * layer anywhere in the component by its ID; the rest of a longer key overrides a layer inside the
 * instance that one is.
 */
export function copyLayers(
  layers: readonly PenNode[],
  useId: string,
  overrides: Overrides = {}
): PenNode[] {
  return layers.map((layer) => copyLayer(layer, useId, overrides))
}
