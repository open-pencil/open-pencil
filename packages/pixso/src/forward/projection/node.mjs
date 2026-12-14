import { ok } from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'

import { projectBindings } from './bindings.mjs'
import { layoutFields, projectLayoutDefaults } from './layout.mjs'

const styles = {
  styleIdForFill: ['inheritFillStyleID', 'FILL'],
  styleIdForStrokeFill: ['inheritStrokeStyleID', 'FILL'],
  styleIdForGrid: ['inheritGridStyleID', 'GRID'],
  styleIdForEffect: ['inheritEffectStyleID', 'EFFECT'],
  styleIdForText: ['inheritTextStyleID', 'TEXT']
}

const unsupportedFields = [
  'variantPropSpecs',
  'detachedSymbolId',
  'textExplicitLayoutVersion',
  'textBidiVersion',
  'emojiImageSet',
  'stackLayoutVersion',
  'textDecorationSkipInk',
  'vectorOperationVersion',
  'lockMode',
  'textUnderlineOffset',
  'textDecorationThickness',
  'sectionStatusInfo',
  'isCollectionExtendable',
  'isPageDivider',
  'handoffStatusMap',
  'libraryMoveHistory',
  'codeExportName',
  'sourceControlConfig',
  'makeContentState'
]

function projectStyle({ document, owner, put, mapped }, value, key) {
  const [targetField, styleType] = styles[key]
  put(targetField, document.link(key, value, styleType, owner))
  mapped(key)
}

function textUnits(k, v) {
  if (v.units === 'PIXELS') return v
  if (k === 'lineHeight' && v.units === 'PERCENT' && v.value === 100)
    return { units: 'RAW', value: 1 }
  if (v.units === 'PERCENT') return { ...v, value: Math.fround(v.value / 100) }
  if (k === 'lineHeight' && v.units === 'RAW') return { units: 'PERCENT', value: v.value }
  throw new Error('Unverified ' + k + ' unit ' + v.units)
}

function projectText({ source, put }) {
  if (!source.textData && !source.derivedTextData) return
  const text = source.textData ?? {}
  const layout = source.derivedTextData ?? {}
  for (const k of Object.keys(layout))
    ok(!Object.hasOwn(text, k) || same(text[k], layout[k]), 'conflicting text ' + k)
  put('textData', { ...text, ...layout })
}

export function prepareNode(record) {
  const { source, put } = record
  const stack = !!source.stackMode && source.stackMode !== 'NONE'
  // Match OpenPencil's isFrameStoredGroup and FIG clipsContent semantics.
  const fit = source.type === 'FRAME' && source.resizeToFit === true
  const node = { ...record, stack, fit, group: fit && !stack, grid: source.stackMode === 'GRID' }
  projectLayoutDefaults(node)
  if (source.styleType && source.key)
    put('sharedStyleMasterData', {
      styleKey: source.key,
      sortPosition: source.parentIndex.position
    })
  projectBindings(node)
  projectText(node)
  return node
}

function alreadyProjected() {
  // The node prelude emitted the merged field, if any.
}

function ligatures({ mapped, limit }, value, key) {
  if (!value) limit(key + '.false')
  else mapped(key + '.default')
}

function limitField({ kind, limit }, _value, key) {
  limit(kind + '.' + key)
}

export const nodeFields = {
  ...layoutFields,
  ...Object.fromEntries(Object.keys(styles).map((key) => [key, projectStyle])),
  ...Object.fromEntries(unsupportedFields.map((key) => [key, limitField])),
  textData: alreadyProjected,
  derivedTextData: alreadyProjected,
  variableConsumptionMap: alreadyProjected,
  parameterConsumptionMap: alreadyProjected,
  componentPropDefs: ({ put }, value) => put('componentPropDef', value),
  componentPropRefs: ({ put }, value) => put('componentPropRef', value),
  componentPropAssignments: ({ put }, value) => put('componentPropAssignment', value),
  guidPath: ({ document, source, put }, _value, key) =>
    put(key, { guids: document.paths.address(source) }),
  vectorData({ document, put, limit }, value, key) {
    if (!value.styleOverrideTable?.some((row) => Object.hasOwn(row, 'fillPaints'))) {
      put(key, value)
      return
    }
    const { paints, vertices } = document.geometry.splitRegionFills(value, limit)
    if (paints.length) put('vectorPaints', paints)
    put(key, { ...value, styleOverrideTable: vertices })
  },
  type({ group, put }, value, key) {
    if (value === 'ROUNDED_RECTANGLE') put(key, 'RECTANGLE')
    else put(key, group ? 'GROUP' : value)
  },
  prototypeStartingPoint: ({ put }, value) => put('prototypeStartPt', value),
  strokeSeed({ put, limit }, value, key) {
    if (typeof value !== 'bigint') {
      put(key, value)
      return
    }
    ok(value >= 0n && value < 1n << 64n, 'invalid seed')
    const int = BigInt.asIntN(32, value)
    if (int !== value) limit('stroke-seed-high-bits')
    put(key, Number(int))
  },
  lineHeight: ({ put }, value, key) => put(key, textUnits(key, value)),
  letterSpacing: ({ put }, value, key) => put(key, textUnits(key, value)),
  fontVariantCommonLigatures: ligatures,
  fontVariantContextualLigatures: ligatures,
  listSpacing(record, value, key) {
    if (value !== 0) limitField(record, value, key)
  },
  codeObjectType({ put, limit }, value, key) {
    if (value === 'WEB_LAYER_GENERIC') limit('unavailable-code-object')
    else put(key, value)
  }
}

export const textStyleFields = {
  ...nodeFields,
  fontVersion: ({ limit }) => limit('range-font-version')
}

export const vectorStyleFields = {
  ...nodeFields,
  cornerSmoothing({ put }, value, key) {
    if (value !== 0) put(key, value)
  },
  strokeCapSize({ put }, value, key) {
    if (value.units !== 'RAW' || value.value !== 0) put(key, value)
  }
}
