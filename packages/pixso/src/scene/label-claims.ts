import { compact, isEqual } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { guid, list, record } from './wire'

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

// A cleared style and its authored metrics must travel together. Equality of
// the current size with the master's size is not permission to drop a claim.
export function labelClaims(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  resolve: (id: string) => { raw: RuntimeMessage; node: SceneNode } | undefined
) {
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
    return
  const rootFields = sizing ? ['name', 'primaryAxisSizing'] : ['name']
  if (rows.length === 1)
    return sizing ? undefined : { rootFields, fontFields: [], style: undefined }
  const font = record(override?.fontName)
  // The dense writer records the version, neutral tracking, and empty axes as a unit.
  // Do not ignore a variable edit, a different tracking value or a partially known tuple.
  const dense =
    source.textUserLayoutVersion === 4 &&
    source.textTracking === 0 &&
    isEqual(source.fontVariations, []) &&
    source.variableConsumptionMap === undefined &&
    override?.textUserLayoutVersion !== undefined
  const defaults = dense
    ? {
        textTracking: 0,
        textUserLayoutVersion: 5,
        fontVariations: [],
        variableConsumptionMap: { entries: [] }
      }
    : {}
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
    return
  if (isEqual(override.inheritTextStyleID, unset))
    return {
      rootFields,
      fontFields: detachedFields,
      style: { id: null, family: font.family, style: font.style, size: override.fontSize }
    }
  const ref = guid(override.inheritTextStyleID),
    target = ref && resolve(ref)
  if (
    !target ||
    target.node.sharedStyleType !== 'TEXT' ||
    !target.node.source.id ||
    target.raw.isSoftDeleted ||
    target.raw.variableConsumptionMap ||
    target.raw.isOverrideOverTextStyle ||
    !isEqual(override.inheritTextStyleID, target.raw.guid) ||
    isEqual(override.inheritTextStyleID, source.inheritTextStyleID)
  )
    return
  // A live style, not the saved fallback spelling, supplies the effective face. Require
  // the cache's own metadata to agree with the exact selected style, including digest.
  const face = record(target.raw.fontName),
    meta = list(record(target.raw.textData)?.fontMetaData)
  const data = compact(list(raw.derivedSymbolData).map((r) => record(record(r)?.textData)))
  if (
    !face ||
    !face.postscript ||
    face.postscript !== font.family.replaceAll(' ', '') + '-' + font.style.replaceAll(' ', '') ||
    !isEqual(face, source.fontName) ||
    meta.length !== 1 ||
    data.length !== 1 ||
    !isEqual(data[0]?.fontMetaData, meta) ||
    !isEqual(target.raw.lineHeight, override.lineHeight) ||
    !isEqual(target.raw.letterSpacing, override.letterSpacing) ||
    target.node.fontSize !== override.fontSize
  )
    return
  return {
    rootFields,
    fontFields: detachedFields,
    style: {
      id: target.node.source.id,
      family: target.node.fontFamily,
      style: target.node.fontStyle,
      size: override.fontSize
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
