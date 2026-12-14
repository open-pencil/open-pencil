import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'

import { sameDirectVectorCache } from './duplicate-vector-cache'
import { clipsChildren, fieldValue, guid, list, number, record } from './wire'

const physical = [
  'guid',
  'parentIndex',
  'type',
  'transform',
  'overlayPositionType',
  'sharedSymbolVersion',
  'symbolData',
  'derivedSymbolData',
  'frameMaskDisabled'
]
const forbidden = [
  'componentPropRef',
  'componentPropDef',
  'componentPropAssignment',
  'componentPropAssignments',
  'variableModeBySetMap',
  'prototypeInteractions'
]
const affineZero = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
function translation(v: RuntimeValue | undefined) {
  const t = record(v)
  return (
    t &&
    number(t.m02) !== undefined &&
    number(t.m12) !== undefined &&
    isEqual(t, { ...affineZero, m02: t.m02, m12: t.m12 })
  )
}
function svgPreset(raw: RuntimeValue | undefined) {
  const rows = list(raw),
    item = record(rows[0])
  if (
    rows.length !== 1 ||
    !item ||
    !(item.colorProfile === 'SRGB' || item.colorProfile === 'DOCUMENT')
  )
    return undefined
  return isEqual(item, {
    suffix: '',
    imageType: 'SVG',
    constraint: { type: 'CONTENT_SCALE', value: 1 },
    svgDataName: true,
    svgIDMode: 'IF_NEEDED',
    svgOutlineText: true,
    contentsOnly: true,
    svgForceStrokeMasks: false,
    colorProfile: item.colorProfile
  })
    ? rows
    : undefined
}

function sameVectorRootFields(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  masterPreset: ReturnType<typeof svgPreset>
) {
  return (
    !forbidden.some(
      (k) => fieldValue(raw, k) !== undefined || fieldValue(master, k) !== undefined
    ) &&
    fieldValue(raw, 'exportSettings') === undefined &&
    (fieldValue(master, 'exportSettings') === undefined || !!masterPreset) &&
    fieldValue(master, 'variableConsumptionMap') === undefined &&
    (fieldValue(master, 'stackMode') === undefined || master.stackMode === 'NONE') &&
    // The projected v10.04 instance can spell the master's implicit clipping explicitly.
    clipsChildren(raw) === clipsChildren(master) &&
    isEqual(
      omit(raw, [...physical, 'variableConsumptionMap']),
      omit(master, [...physical, 'exportSettings'])
    )
  )
}

export function provenVectorRoot(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const symbol = record(raw.symbolData),
    id = guid(master.guid),
    size = record(raw.size),
    width = number(size?.x),
    height = number(size?.y)
  const masterPreset = svgPreset(master.exportSettings)
  if (
    raw.type !== 'INSTANCE' ||
    master.type !== 'SYMBOL' ||
    !symbol ||
    !id ||
    guid(symbol.symbolID) !== id ||
    !width ||
    !height ||
    width <= 0 ||
    height <= 0 ||
    !translation(raw.transform) ||
    !translation(master.transform) ||
    Object.keys(symbol).some(
      (k) => !['symbolID', 'uniformScaleFactor', 'symbolOverrides'].includes(k)
    ) ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    !sameVectorRootFields(raw, master, masterPreset)
  )
    return undefined
  if (!sameDirectVectorCache(raw, master, children)) return undefined
  return { symbol, width, masterPreset }
}

/** Unit-scale geometry is unchanged; only the identity width alias is locally authored. */
export function rootWidthAlias(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const base = provenVectorRoot(raw, master, children)
  if (!base) return undefined
  const { symbol, width, masterPreset } = base
  const outer = record(raw.variableConsumptionMap),
    entries = list(outer?.entries),
    binding = record(entries[0]),
    data = record(binding?.variableData)
  const target = record(record(data?.value)?.alias)
  if (
    entries.length !== 1 ||
    !target ||
    !guid(target.guid) ||
    Object.keys(target).length !== 1 ||
    !isEqual(outer, {
      entries: [
        {
          variableField: 'WIDTH',
          variableData: { dataType: 'ALIAS', resolvedDataType: 'FLOAT', value: { alias: target } }
        }
      ]
    })
  )
    return undefined
  const identity = {
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT',
    value: {
      expressionValue: {
        expressionFunction: 'MULTIPLY',
        expressionArguments: [
          { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: { floatValue: 1 } },
          data
        ]
      }
    }
  }
  if (
    !isEqual(symbol.symbolOverrides, [
      {
        guidPath: { guids: [master.guid] },
        variableConsumptionMap: { entries: [{ variableField: 'WIDTH', variableData: identity }] }
      }
    ])
  )
    return undefined
  return { width, masterPreset }
}
