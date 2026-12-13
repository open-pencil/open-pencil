import { isEqual } from 'es-toolkit/predicate'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

const SHAPING_FIELDS = [
  'fontSize',
  'fontName',
  'fontVariations',
  'detachOpticalSizeFromFontSize',
  'letterSpacing',
  'lineHeight',
  'textCase',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'styleIdForText',
  'fontVariantNumericFigure',
  'fontVariantNumericSpacing',
  'fontVariantCommonLigatures',
  'fontVariantContextualLigatures'
] as const

/** Drop source glyph caches only when a patch changes shaping and supplies no replacement. */
export function invalidateInheritedTextData(
  source: NodeChange,
  patch: Record<string, unknown>
): void {
  if ('derivedTextData' in patch) return
  const text = patch.textData as NodeChange['textData']
  const changedText =
    text !== undefined &&
    Object.entries(text).some(
      ([field, value]) =>
        !isEqual(value, source.textData?.[field as keyof NonNullable<NodeChange['textData']>])
    )
  if (
    changedText ||
    SHAPING_FIELDS.some((field) => {
      if (!(field in patch)) return false
      if (field === 'fontVariantNumericFigure' || field === 'fontVariantNumericSpacing')
        return (source[field] ?? 'NORMAL') !== (patch[field] ?? 'NORMAL')
      return !isEqual(source[field], patch[field])
    })
  ) {
    // A changed layout invalidates positions and outlines, not the metrics of named faces.
    const fonts = source.derivedTextData?.fontMetaData
    source.derivedTextData = !changedText && fonts?.length ? { fontMetaData: fonts } : undefined
  }
}
