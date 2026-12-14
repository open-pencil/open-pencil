// The content plugin data a copy takes from its component's layer when an instance syncs.
import { isEqual } from 'es-toolkit/predicate'

import { tintedPaintKind } from '../icons/model'
import { imagePaintHashes } from '../images'
import {
  isPluginDataEntry,
  pluginDataEntry,
  readPluginData,
  withoutPluginData,
  type PluginDataKey
} from '../plugin-data/field'
import { CONTENT_PLUGIN_DATA, OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import { shaderEffectImages } from '../shaders/model'
import type { PluginDataEntry, SceneNode } from '../types'

interface MarkSync {
  copy: SceneNode
  layer: SceneNode
  /** The paints and effects the copy has once the sync writes them. */
  synced: Pick<SceneNode, 'fills' | 'strokes' | 'effects'>
  /** A field the copy keeps as its own: overridden, bound, or driven by a property. */
  kept: (field: string) => boolean
}

/** The entries a copy ends up with under one key. */
type MarkRule = (sync: MarkSync) => PluginDataEntry[]

/** A paint list by the kind OkHCL colors and icon tints name it. */
const PAINT_LISTS = { fill: 'fills', stroke: 'strokes' } as const
const PAINT_KINDS = ['fill', 'stroke'] as const

function entriesOf(node: SceneNode, field: PluginDataKey): PluginDataEntry[] {
  return node.pluginData.filter((entry) => isPluginDataEntry(entry, field))
}

/** The layer's entries: a mark no instance override reaches. */
const followLayer =
  (field: PluginDataKey): MarkRule =>
  ({ layer }) =>
    entriesOf(layer, field)

/**
 * One entry per paint, as an OkHCL color is: a fill's from whichever of the copy and the layer
 * the copy's fills come from, a stroke's likewise.
 */
const okhclColors: MarkRule = ({ copy, layer, kept }) => {
  const field = OPEN_PENCIL_PLUGIN_DATA.okhcl
  return PAINT_KINDS.flatMap((kind) =>
    entriesOf(kept(PAINT_LISTS[kind]) ? copy : layer, field).filter(
      (entry) => field.decode(entry.value)?.kind === kind
    )
  )
}

/**
 * Which paint lists an icon path's color sets, with their own opacity, each as its list is
 * synced.
 */
const iconTint: MarkRule = ({ copy, layer, kept }) => {
  const field = OPEN_PENCIL_PLUGIN_DATA.iconTint
  const tint = PAINT_KINDS.flatMap((kind) => {
    const from = kept(PAINT_LISTS[kind]) ? copy : layer
    const entry = readPluginData(from.pluginData, field)?.find(
      (paint) => tintedPaintKind(paint) === kind
    )
    return entry === undefined ? [] : [entry]
  })
  return tint.length > 0 ? [pluginDataEntry(field, tint)] : []
}

/**
 * Entries matched to a paint or Shader effect by its frame's image: each image the copy's
 * synced lists show takes the entry of whichever of the copy and the layer that list comes from.
 */
function stillPaints(
  field: typeof OPEN_PENCIL_PLUGIN_DATA.shader | typeof OPEN_PENCIL_PLUGIN_DATA.mesh,
  withEffects: boolean
): MarkRule {
  return ({ copy, layer, synced, kept }) => {
    const lists = [
      { list: 'fills', images: imagePaintHashes(synced.fills) },
      { list: 'strokes', images: imagePaintHashes(synced.strokes) },
      ...(withEffects ? [{ list: 'effects', images: shaderEffectImages(synced.effects) }] : [])
    ]
    const byImage = new Map<string, PluginDataEntry>()
    for (const { list, images } of lists) {
      const entries = entriesOf(kept(list) ? copy : layer, field)
      for (const image of images) {
        const entry = entries.find((item) => field.decode(item.value)?.image === image)
        if (entry && !byImage.has(image)) byImage.set(image, entry)
      }
    }
    return [...byImage.values()]
  }
}

/** A Lottie frame's mark, unless the copy was made plain layers, which it then stays. */
const lottieMark: MarkRule = ({ copy, layer }) => {
  const field = OPEN_PENCIL_PLUGIN_DATA.lottie
  const own = entriesOf(copy, field)
  return own.some((entry) => field.decode(entry.value)?.detached) ? own : entriesOf(layer, field)
}

/**
 * Content fields whose value belongs to a property an instance can override; every other one
 * follows the layer. A new content field follows unless it is listed here.
 */
const PROPERTY_MARKS: ReadonlyMap<string, MarkRule> = new Map([
  [OPEN_PENCIL_PLUGIN_DATA.okhcl.key, okhclColors],
  [OPEN_PENCIL_PLUGIN_DATA.iconTint.key, iconTint],
  [OPEN_PENCIL_PLUGIN_DATA.shader.key, stillPaints(OPEN_PENCIL_PLUGIN_DATA.shader, true)],
  [OPEN_PENCIL_PLUGIN_DATA.mesh.key, stillPaints(OPEN_PENCIL_PLUGIN_DATA.mesh, false)],
  [OPEN_PENCIL_PLUGIN_DATA.lottie.key, lottieMark]
])

/**
 * What the copy is in its parent's listing, which stays the component's even in a copy that
 * shows another component.
 */
const PLACE_MARKS: ReadonlySet<string> = new Set([OPEN_PENCIL_PLUGIN_DATA.listingPart.key])

/**
 * The plugin data a copy has once it takes its component layer's content marks, or undefined
 * when they already match. A mark tied to paints follows as those paints do; a copy that shows
 * another component (`swapped`) keeps every mark of what it shows but its place in a listing.
 */
export function syncedContentMarks(
  sync: MarkSync & { swapped: boolean }
): PluginDataEntry[] | undefined {
  let entries: PluginDataEntry[] | undefined
  for (const field of CONTENT_PLUGIN_DATA) {
    if (sync.swapped && !PLACE_MARKS.has(field.key)) continue
    const next = (PROPERTY_MARKS.get(field.key) ?? followLayer(field))(sync)
    if (isEqual(entriesOf(sync.copy, field), next)) continue
    entries = [...withoutPluginData(entries ?? sync.copy.pluginData, [field]), ...next]
  }
  return entries
}
