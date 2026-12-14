import { compact, isEqual } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { fieldValue, guid, list, record } from './wire'

const detachedFields = [
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'italic',
  'textStyleId',
  'fontSize',
  'letterSpacing',
  'lineHeight'
]
const unset = { sessionID: 0xffffffff, localID: 0xffffffff }

type StyleTarget = { raw: RuntimeMessage; node: SceneNode }
type ResolveStyle = (id: string) => StyleTarget | undefined

function labelOverrideRows(raw: RuntimeMessage, master: RuntimeMessage) {
  const rows = list(record(raw.symbolData)?.symbolOverrides)
  const root = record(rows[0]),
    override = record(rows[1])
  const sizing = root?.stackPrimarySizing !== undefined
  if (
    !root ||
    ![1, 2].includes(rows.length) ||
    !isEqual(root, {
      guidPath: { guids: [master.guid] },
      size: raw.size,
      name: raw.name,
      ...(sizing ? { stackPrimarySizing: 'RESIZE_TO_FIT' } : {})
    })
  )
    return undefined
  return { sizing, override, rootOnly: rows.length === 1 }
}

function denseFontDefaults(source: RuntimeMessage, override: RuntimeMessage | undefined) {
  // The dense writer records the version, neutral tracking, and empty axes as a unit.
  // Do not ignore a variable edit, a different tracking value or a partially known tuple.
  const dense =
    source.textUserLayoutVersion === 4 &&
    source.textTracking === 0 &&
    isEqual(source.fontVariations, []) &&
    fieldValue(source, 'variableConsumptionMap') === undefined &&
    override?.textUserLayoutVersion !== undefined
  return dense
    ? {
        textTracking: 0,
        textUserLayoutVersion: 5,
        fontVariations: [],
        variableConsumptionMap: { entries: [] }
      }
    : {}
}

function authoredFontOverride(source: RuntimeMessage, override: RuntimeMessage | undefined) {
  const font = record(override?.fontName)
  const defaults = denseFontDefaults(source, override)
  if (
    !font ||
    !override ||
    typeof font.family !== 'string' ||
    !font.family ||
    typeof font.style !== 'string' ||
    !font.style ||
    typeof override.fontSize !== 'number' ||
    override.fontSize <= 0 ||
    !isEqual(override, {
      guidPath: { guids: [source.guid] },
      fontName: { family: font.family, style: font.style, postscript: '' },
      fontSize: override.fontSize,
      fontVersion: '',
      letterSpacing: source.letterSpacing,
      lineHeight: source.lineHeight,
      inheritTextStyleID: override.inheritTextStyleID,
      ...defaults
    })
  )
    return undefined
  return {
    family: font.family,
    style: font.style,
    size: override.fontSize,
    styleId: override.inheritTextStyleID,
    lineHeight: override.lineHeight,
    letterSpacing: override.letterSpacing
  }
}

type AuthoredFont = NonNullable<ReturnType<typeof authoredFontOverride>>

function selectedTextStyle(source: RuntimeMessage, font: AuthoredFont, resolve: ResolveStyle) {
  const ref = guid(font.styleId),
    target = ref && resolve(ref)
  if (
    !target ||
    target.node.sharedStyleType !== 'TEXT' ||
    !target.node.source.id ||
    target.raw.isSoftDeleted ||
    target.raw.variableConsumptionMap ||
    target.raw.isOverrideOverTextStyle ||
    !isEqual(font.styleId, target.raw.guid) ||
    isEqual(font.styleId, source.inheritTextStyleID)
  )
    return undefined
  return target
}

function repeatsSelectedFont(
  raw: RuntimeMessage,
  source: RuntimeMessage,
  font: AuthoredFont,
  target: StyleTarget
) {
  // A live style, not the saved fallback spelling, supplies the effective face. Require
  // the cache's own metadata to agree with the exact selected style, including digest.
  const face = record(target.raw.fontName),
    meta = list(record(target.raw.textData)?.fontMetaData)
  const data = compact(list(raw.derivedSymbolData).map((r) => record(record(r)?.textData)))
  return (
    !!face &&
    !!face.postscript &&
    face.postscript === font.family.replaceAll(' ', '') + '-' + font.style.replaceAll(' ', '') &&
    isEqual(face, source.fontName) &&
    meta.length === 1 &&
    data.length === 1 &&
    isEqual(data[0]?.fontMetaData, meta) &&
    isEqual(target.raw.lineHeight, font.lineHeight) &&
    isEqual(target.raw.letterSpacing, font.letterSpacing) &&
    target.node.fontSize === font.size
  )
}

// A cleared style and its authored metrics must travel together. Equality of
// the current size with the master's size is not permission to drop a claim.
export function labelClaims(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  resolve: ResolveStyle
) {
  const rows = labelOverrideRows(raw, master)
  if (!rows) return undefined
  const rootFields = rows.sizing ? ['name', 'primaryAxisSizing'] : ['name']
  if (rows.rootOnly)
    return rows.sizing ? undefined : { rootFields, fontFields: [], style: undefined }
  const font = authoredFontOverride(source, rows.override)
  if (!font) return undefined
  if (isEqual(font.styleId, unset))
    return {
      rootFields,
      fontFields: detachedFields,
      style: { id: null, family: font.family, style: font.style, size: font.size }
    }
  const target = selectedTextStyle(source, font, resolve)
  if (!target || !repeatsSelectedFont(raw, source, font, target)) return undefined
  return {
    rootFields,
    fontFields: detachedFields,
    style: {
      id: target.node.source.id,
      family: target.node.fontFamily,
      style: target.node.fontStyle,
      size: font.size
    }
  }
}
export function detachedMetrics(
  source: SceneNode,
  copy: SceneNode,
  claim: NonNullable<NonNullable<ReturnType<typeof labelClaims>>['style']>
) {
  return (
    source.type === 'TEXT' &&
    !!source.textStyleId &&
    copy.textStyleId === claim.id &&
    copy.fontFamily === claim.family &&
    copy.fontStyle === claim.style &&
    copy.fontSize === claim.size &&
    copy.fontSize === source.fontSize &&
    copy.fontWeight === source.fontWeight &&
    copy.italic === source.italic &&
    copy.styleRuns.length === 0 &&
    Object.keys(copy.boundVariables).every(
      (k) => k.startsWith('fills/') || k.startsWith('strokes/')
    )
  )
}
