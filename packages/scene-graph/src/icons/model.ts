import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { Icon, IconPaint, IconTintPaint } from './schema'

/** The icon a frame draws, or null when it is not an icon or its data is unreadable. */
export function readIcon(node: SceneNode): Icon | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.icon) ?? null
}

/** The node's plugin data with the icon set, or removed when null. */
export function withIcon(node: SceneNode, icon: Icon | null): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.icon, icon ?? undefined)
}

/**
 * Whether code can draw the icon from its name alone, as Iconify's components do. An icon with
 * options was drawn from a set of our own, such as a font at its axes, so it exports as the paths
 * it draws.
 */
export function isNamedIcon(icon: Icon): boolean {
  return icon.options === undefined
}

/** The layer name an icon is placed with: its name in the set, such as `cat` for `mdi:cat`. */
export function iconLayerName(name: string): string {
  return name.slice(name.indexOf(':') + 1)
}

/**
 * Whether `layerName` is the name an icon `name` was placed with, rather than one someone gave
 * it: `cat`, or `Icon / mdi:cat` as icons were named before.
 */
export function isPlacedIconName(layerName: string, name: string): boolean {
  return layerName === iconLayerName(name) || layerName === `Icon / ${name}`
}

/** The names of the icons among `nodes`, each once, in the order they are first met. */
export function iconNames(nodes: Iterable<SceneNode>): string[] {
  const names = new Set<string>()
  for (const node of nodes) {
    const icon = readIcon(node)
    if (icon) names.add(icon.name)
  }
  return [...names]
}

/** The paints of an icon path that its icon's color sets; none when it keeps its own colors. */
export function readIconTint(node: SceneNode): readonly IconPaint[] {
  return readIconTintPaints(node).map(tintedPaintKind)
}

/** An icon path's tinted paints as recorded, with their own opacity where it was. */
export function readIconTintPaints(node: SceneNode): readonly IconTintPaint[] {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.iconTint) ?? []
}

/** Which paint a tinted paint entry is. */
export function tintedPaintKind(entry: IconTintPaint): IconPaint {
  return typeof entry === 'string' ? entry : entry.paint
}

/** The path's plugin data with its tinted paints, or removed when there are none. */
export function withIconTint(
  node: SceneNode,
  paints: readonly IconTintPaint[]
): SceneNode['pluginData'] {
  return withPluginData(
    node.pluginData,
    OPEN_PENCIL_PLUGIN_DATA.iconTint,
    paints.length > 0 ? [...paints] : undefined
  )
}
