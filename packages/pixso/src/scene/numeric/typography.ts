import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import type { PixsoLayer as L } from '../wire'

export function face(
  override: R,
  source: L,
  copy: N,
  numeric: boolean,
  style?: N,
  repeatedVersion = false
) {
  const authored = source.authoredText
  if (!authored || authored.variableConsumptionMap || authored.variableModeBySetMap) return false
  for (const key of [
    'fontName',
    'fontSize',
    'letterSpacing',
    'lineHeight',
    'fontVariantNumericFigure',
    'fontVariantNumericSpacing'
  ]) {
    if (Object.hasOwn(authored, key) && !isEqual(authored[key], source.raw[key])) return false
  }
  const extra = numeric
    ? { fontVariantNumericFigure: 'LINING', fontVariantNumericSpacing: 'TABULAR' }
    : {}
  const common = {
    guidPath: override.guidPath,
    fontName: { family: 'Golos Text', style: 'Regular', postscript: '' },
    fontSize: numeric ? 14 : 16,
    fontVersion: '',
    letterSpacing: { value: 0, units: 'PERCENT' },
    lineHeight: { value: 20, units: 'PIXELS' },
    inheritTextStyleID: style
      ? override.inheritTextStyleID
      : { sessionID: 4294967295, localID: 4294967295 },
    ...extra
  }
  const sparse = {
    ...common,
    textTracking: 0,
    fontVariations: [],
    variableConsumptionMap: { entries: [] },
    ...(numeric || repeatedVersion ? { textUserLayoutVersion: 5 } : {})
  }
  if (
    !isEqual(override, common) &&
    !(
      isEqual(override, sparse) &&
      source.raw.textTracking === 0 &&
      isEqual(source.raw.fontVariations, []) &&
      source.raw.textUserLayoutVersion === (numeric ? 3 : 5)
    )
  )
    return false
  return decodedFace(copy, numeric, common.fontSize, style)
}

// The supported wire face must also match the decoded typographic metrics.
function decodedFace(copy: N, numeric: boolean, fontSize: number, style: N | undefined) {
  return (
    copy.textStyleId === (style?.source.id ?? null) &&
    copy.fontFamily === (style ? 'Golos' : 'Golos Text') &&
    copy.fontStyle === (style ? 'Text Regular' : 'Regular') &&
    copy.fontSize === fontSize &&
    copy.fontWeight === 400 &&
    !copy.italic &&
    isEqual(copy.letterSpacing, { value: 0, unit: 'PERCENT' }) &&
    isEqual(copy.lineHeight, { value: 20, unit: 'PIXELS' }) &&
    isEqual(
      copy.fontFeatures,
      numeric
        ? [
            { tag: 'LNUM', enabled: true },
            { tag: 'TNUM', enabled: true }
          ]
        : []
    )
  )
}
