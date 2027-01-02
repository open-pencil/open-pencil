import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { symbolOverridesOf } from '../instance-overrides/types'
import { rememberDetachedStyle } from '../node-change/style/detached'
import { referencedStyle } from '../node-change/style/lookup'
import { applyFillStyleRef, applyStyleRefsToFields } from '../node-change/style/refs'
import { mergeVariableConsumptionMaps } from '../node-change/variable/bindings'
import { STYLE_REFERENCE_FIELDS, vectorStyleTable } from './style-dependencies'

/**
 * Gives a record the fields of the styles it names, as do its overrides, its text's ranges and its
 * vector's regions, whose style table entry may name a style without its paints. A style's own
 * record keeps its fields: Figma ignores the style references it carries, even one naming itself.
 */
export function resolveStyleFields(
  styles: Parameters<typeof applyStyleRefsToFields>[0],
  node: NodeChange,
  assets: ReadonlyMap<string, string>
): void {
  if (node.styleType) return
  applyStyleRefsToFields(styles, node, assets)
  paintTextRangesFromFillStyles(styles, node, assets)
  for (const entry of vectorStyleTable(node)) applyStyleRefsToFields(styles, entry, assets)
  for (const record of [
    node,
    ...(node.textData?.styleOverrideTable ?? []),
    ...vectorStyleTable(node)
  ])
    detachDeletedStyles(styles, record, assets)
  for (const override of symbolOverridesOf(node)) resolveStyleFields(styles, override, assets)
}

/**
 * A layer whose style Figma deleted shows detached, as Figma shows it: it keeps the values the
 * style gave it, and a text the variables its style bound, without the reference. The archive
 * keeps the reference for a layer left as is.
 */
function detachDeletedStyles(
  styles: Parameters<typeof applyStyleRefsToFields>[0],
  record: NodeChange,
  assets: ReadonlyMap<string, string>
): void {
  for (const field of STYLE_REFERENCE_FIELDS) {
    const style = referencedStyle(styles, record[field], assets)
    if (!style?.isSoftDeleted) continue
    // Paints and effects carry their variables in the values they copied; text fields do not.
    if (field === 'styleIdForText')
      Object.assign(record, mergeVariableConsumptionMaps(record, style))
    rememberDetachedStyle(record, field, record[field])
    record[field] = undefined
  }
}

function paintTextRangesFromFillStyles(
  styles: Parameters<typeof applyFillStyleRef>[0],
  node: NodeChange,
  assets: ReadonlyMap<string, string>
): void {
  for (const range of node.textData?.styleOverrideTable ?? []) {
    applyFillStyleRef(styles, range, assets)
  }
}
