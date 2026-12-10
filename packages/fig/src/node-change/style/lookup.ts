import type { NodeChange, StyleReference } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

export const TEXT_STYLE_FIELDS = [
  'fontSize',
  'fontName',
  'lineHeight',
  'letterSpacing',
  'textDecoration',
  'textCase',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'leadingTrim'
] as const

export type TextStyleField = (typeof TEXT_STYLE_FIELDS)[number]

export type StyleSource = Pick<
  NodeChange,
  | 'type'
  | 'styleType'
  | 'isSoftDeleted'
  | 'fillPaints'
  | 'effects'
  | 'layoutGrids'
  | 'variableConsumptionMap'
  | 'parameterConsumptionMap'
  | TextStyleField
>

export type StyleChangeMap = ReadonlyMap<string, Partial<StyleSource>>

export function referencedStyle(
  changeMap: StyleChangeMap,
  reference: StyleReference | undefined,
  assetRefs?: ReadonlyMap<string, string>
): Partial<StyleSource> | undefined {
  if (reference?.guid) {
    return changeMap.get(guidToString(reference.guid))
  }
  if (!reference?.assetRef || !assetRefs) {
    return undefined
  }
  const { key, version } = reference.assetRef
  const id = (version ? assetRefs.get(`${key}@${version}`) : undefined) ?? assetRefs.get(key)
  return id ? changeMap.get(id) : undefined
}

export function assetIdsByKey(records: Iterable<NodeChange>): Map<string, string> {
  const assets = new Map<string, string>()
  for (const node of records) {
    if (node.guid && typeof node.key === 'string') {
      const id = guidToString(node.guid)
      assets.set(node.key, id)
      if (typeof node.version === 'string') {
        assets.set(`${node.key}@${node.version}`, id)
      }
    }
  }
  return assets
}

export type TextStyleLookup = (
  reference: StyleReference | undefined
) => Partial<StyleSource> | undefined

export function createTextStyleLookup(
  changeMap: StyleChangeMap,
  assetRefs: ReadonlyMap<string, string>
): TextStyleLookup {
  return (reference) => {
    const style = referencedStyle(changeMap, reference, assetRefs)
    return style?.type === 'TEXT' && style.styleType === 'TEXT' ? style : undefined
  }
}

/** The values a text style record leaves out, as Figma omits a field at its default. */
export const TEXT_STYLE_DEFAULTS: Partial<Pick<NodeChange, TextStyleField>> = {
  textDecoration: 'NONE',
  textCase: 'ORIGINAL',
  paragraphSpacing: 0,
  paragraphIndent: 0,
  listSpacing: 0,
  leadingTrim: 'NONE'
}

export function textStyleValues(
  style: Partial<StyleSource>
): Partial<Pick<NodeChange, TextStyleField>> {
  const values: Partial<Pick<NodeChange, TextStyleField>> = { ...TEXT_STYLE_DEFAULTS }
  for (const field of TEXT_STYLE_FIELDS) {
    if (style[field] !== undefined) {
      Object.assign(values, { [field]: style[field] })
    }
  }
  return values
}
