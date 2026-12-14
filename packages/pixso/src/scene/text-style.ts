import { convertFontFeatures } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { parseFontStyle } from '@open-pencil/scene-graph/font-style'

import type { NoteLoss, PixsoResources } from './fields'
import { guid, list, number, record, string } from './wire'

export const TEXT_METRICS = [
  'fontName',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'paragraphIndent',
  'paragraphSpacing',
  'fontVariantNumericFigure',
  'fontVariantNumericSpacing'
]

export function numericFeatures(raw: Partial<RuntimeMessage>, note: NoteLoss) {
  const figure = raw.fontVariantNumericFigure,
    spacing = raw.fontVariantNumericSpacing
  if (figure === undefined && spacing === undefined) return []
  const knownFigure = figure === 'LINING' || figure === 'OLDSTYLE'
  const knownSpacing = spacing === 'TABULAR' || spacing === 'PROPORTIONAL'
  if (!knownFigure && figure !== undefined && figure !== 'NORMAL')
    note('unsupported-numeric-variant')
  if (!knownSpacing && spacing !== undefined && spacing !== 'NORMAL')
    note('unsupported-numeric-variant')
  return convertFontFeatures({
    fontVariantNumericFigure: knownFigure ? figure : undefined,
    fontVariantNumericSpacing: knownSpacing ? spacing : undefined
  })
}

function styleReplacesSavedDecoration(
  raw: RuntimeMessage,
  style: Partial<RuntimeMessage>,
  occurrence: boolean
) {
  // An omitted decoration means NONE on the referenced style. The saved
  // decoration on the layer, like that on an occurrence, can predate the style.
  return (
    style.type === 'TEXT' &&
    style.isSoftDeleted !== true &&
    (occurrence || raw.textDecoration === 'UNDERLINE' || raw.textDecoration === 'STRIKETHROUGH')
  )
}

/** A linked style can replace saved layer defaults. A local override wins per field. */
export function textStyleFields(
  raw: RuntimeMessage,
  resources: PixsoResources,
  note: NoteLoss,
  occurrence = false
): RuntimeMessage | undefined {
  const id = guid(raw.inheritTextStyleID)
  if (!id || id === '0:0' || id === '4294967295:4294967295') return undefined
  const style: Partial<RuntimeMessage> | undefined = resources.style(id, 'TEXT')
  if (!style) {
    note(occurrence ? 'instance-text-style-unresolved' : 'text-style-unresolved')
    return undefined
  }
  const local = (field: string) => raw.isOverrideOverTextStyle === true && Object.hasOwn(raw, field)
  const fields: RuntimeMessage = {}
  for (const key of TEXT_METRICS) {
    const value = style[key]
    if (value !== undefined && !local(key)) fields[key] = value
  }
  if (
    !local('textDecoration') &&
    (style.textDecoration !== undefined || styleReplacesSavedDecoration(raw, style, occurrence))
  )
    fields.textDecoration = style.textDecoration ?? 'NONE'
  if (!local('textCase') && (occurrence || style.textCase !== undefined))
    fields.textCase = style.textCase ?? 'ORIGINAL'
  return fields
}

function metadataFace(font: RuntimeMessage, data: RuntimeMessage | undefined) {
  for (const value of list(data?.fontMetaData)) {
    const metadata = record(value),
      key = record(metadata?.key)
    if (!metadata || !key || key.family !== font.family || key.style !== font.style) continue
    const weight = number(metadata.fontWeight)
    const italic = metadata.fontStyle === 'ITALIC' || metadata.fontStyle === 'OBLIQUE'
    if (weight !== undefined && weight >= 1 && weight <= 1000) return { weight, italic }
  }
  return undefined
}

export function fontFace(
  raw: RuntimeMessage,
  data: RuntimeMessage | undefined,
  resources: PixsoResources
) {
  const font = record(raw.fontName),
    fontStyle = string(font?.style)
  if (!font?.family || !fontStyle) return parseFontStyle(fontStyle)
  const id = guid(raw.inheritTextStyleID)
  const style = id ? resources.style(id, 'TEXT') : undefined
  return (
    metadataFace(font, data) ??
    metadataFace(font, record(style?.textData)) ??
    parseFontStyle(fontStyle)
  )
}
