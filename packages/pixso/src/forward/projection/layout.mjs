import { ok, strictEqual } from 'node:assert/strict'
import { isDeepStrictEqual as same } from 'node:util'

import { guidToString as id } from '@open-pencil/kiwi/fig/guid'

const size = (x) => (x === 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' ? 'RESIZE_TO_FIT' : x)
const distance = (x) => (x === Infinity ? 3.4028234663852886e38 : x)

function tracks(map) {
  const entries = map.entries ?? []
  strictEqual(new Set(entries.map((r) => id(r.id))).size, entries.length, 'duplicate GRID track')
  strictEqual(
    new Set(entries.map((r) => r.position)).size,
    entries.length,
    'duplicate GRID position'
  )
  return [...entries]
    .sort((a, b) => {
      if (a.position < b.position) return -1
      return a.position > b.position ? 1 : 0
    })
    .map((e) => e.id)
}

function sizing(map, order) {
  const entries = map.entries ?? []
  const byGuid = new Map(entries.map((r) => [id(r.id), r.trackSize]))
  strictEqual(byGuid.size, entries.length, 'duplicate GRID track size')
  order ??= entries.map((r) => r.id)
  strictEqual(byGuid.size, order.length, 'incomplete GRID tracks')
  return order.map((g) => {
    const track = byGuid.get(id(g))
    ok(track?.minSizing && same(track.minSizing, track.maxSizing), 'nonuniform GRID sizing')
    return { id: g, ...track.minSizing }
  })
}

export function projectLayoutDefaults({ source, fit, group, stack, grid, put, mapped }) {
  if (fit) {
    put('frameMaskDisabled', true)
    mapped(group ? 'nonclipping-group' : 'nonclipping-fit-stack')
  }
  if (!stack) return
  if (!Object.hasOwn(source, 'stackPrimarySizing')) put('stackPrimarySizing', 'RESIZE_TO_FIT')
  if (!Object.hasOwn(source, 'stackCounterSizing')) put('stackCounterSizing', 'FIXED')
  if (!Object.hasOwn(source, 'stackWrap')) put('stackWrap', 'NO_WRAP')
  if (!Object.hasOwn(source, 'stackReverseZIndex')) put('autoLayoutItemReverseDraw', false)
  for (const [side, value] of Object.entries({
    Left: source.stackHorizontalPadding,
    Right: source.stackPaddingRight,
    Top: source.stackVerticalPadding,
    Bottom: source.stackPaddingBottom
  }))
    put('stackPadding' + side, value ?? source.stackPadding ?? 0)
  put('stackSpacing', grid ? (source.gridColumnGap ?? 0) : (source.stackSpacing ?? 0))
  put('stackCounterSpacing', grid ? (source.gridRowGap ?? 0) : (source.stackCounterSpacing ?? 0))
}

function legacySpacing({ stack, grid, out, put, mapped }, value, key) {
  if (!stack) {
    const padding = {
      stackVerticalPadding: 'stackPaddingTop',
      stackHorizontalPadding: 'stackPaddingLeft'
    }
    put(padding[key] ?? key, value)
  } else if (grid && key === 'stackSpacing' && value !== out.stackSpacing) {
    mapped('grid-column-gap-precedes-legacy-spacing')
  }
}

function gridGap({ source, grid, limit }, value, key) {
  if (grid) return
  const linearField = key === 'gridColumnGap' ? 'stackSpacing' : 'stackCounterSpacing'
  if (value !== (source[linearField] ?? 0)) limit('inactive-' + key)
}

function trackSizes({ source, put }, value, key) {
  const axes = source[key.slice(0, -6)]
  put(key, sizing(value, axes && tracks(axes)))
}

function sizeConstraint({ put, limit }, value, key) {
  if (!value.value) limit('clear.' + key)
  else put(key, { x: distance(value.value.x), y: distance(value.value.y) })
}

export const layoutFields = {
  resizeToFit({ fit, put }, value, key) {
    if (!fit) put(key, value)
  },
  frameMaskDisabled({ fit, put }, value, key) {
    if (!fit) put(key, value)
  },
  stackChildPrimaryGrow({ put }, value) {
    ok(value === 0 || value === 1, 'unsupported grow ratio')
    put('stackChildPrimarySizing', value ? 'RESIZE_TO_FIT' : 'FIXED')
  },
  stackChildAlignSelf({ put, limit }, value) {
    if (value !== 'STRETCH' && value !== 'AUTO') limit('child-align.' + value)
    put('stackChildCounterSizing', value === 'STRETCH' ? 'RESIZE_TO_FIT' : 'FIXED')
  },
  stackPositioning({ put }, value) {
    ok(['AUTO', 'ABSOLUTE'].includes(value))
    put('autoLayoutAbsolutePos', value === 'ABSOLUTE')
  },
  stackReverseZIndex: ({ put }, value) => put('autoLayoutItemReverseDraw', value),
  bordersTakeSpace: ({ put }, value) => put('autoLayoutIncludeBorders', value),
  stackPrimaryAlignItems: ({ put }, value, key) =>
    put(key, value === 'SPACE_BETWEEN' ? 'SPACE_EVENLY' : value),
  stackPrimarySizing: ({ put }, value, key) => put(key, size(value)),
  stackCounterSizing: ({ put }, value, key) => put(key, size(value)),
  stackHorizontalPadding: legacySpacing,
  stackVerticalPadding: legacySpacing,
  stackPaddingRight: legacySpacing,
  stackPaddingBottom: legacySpacing,
  stackPadding: legacySpacing,
  stackSpacing: legacySpacing,
  stackCounterSpacing: legacySpacing,
  gridColumnGap: gridGap,
  gridRowGap: gridGap,
  gridRows: ({ put }, value, key) => put(key, tracks(value)),
  gridColumns: ({ put }, value, key) => put(key, tracks(value)),
  gridRowsSizing: trackSizes,
  gridColumnsSizing: trackSizes,
  minSize: sizeConstraint,
  maxSize: sizeConstraint,
  targetAspectRatio: sizeConstraint
}
