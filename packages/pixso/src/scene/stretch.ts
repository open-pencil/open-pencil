import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'

import { blob, fieldValue, list, record, number, guid, type PixsoLayer } from './wire'
const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const path = (guid: RuntimeValue) => ({ guids: [guid] })
function rectangle(raw: RuntimeMessage, width: number, blobs: readonly RuntimeValue[]) {
  const shapes = list(raw.fillGeometry),
    shape = record(shapes[0])
  if (
    shapes.length !== 1 ||
    !shape ||
    (shape.windingRule !== 'NONZERO' && shape.windingRule !== 'ODD') ||
    Object.keys(shape).length !== 2
  )
    return false
  const bytes = blob(blobs, shape.blobIndex)
  if (bytes?.length !== 46 || bytes[45] !== 0) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Exactly one simple closed loop: ODD and NONZERO agree. Prove all
  // corners in order including the closing edge, regardless of starting corner.
  const corners = [
    [0, 0],
    [width, 0],
    [width, 1],
    [0, 1]
  ]
  const start = corners.findIndex(
    ([x, y]) => view.getFloat32(1, true) === x && view.getFloat32(5, true) === y
  )
  if (start === -1) return false
  let i = 0
  for (let j = 0; j <= 4; j++) {
    const [x, y] = corners[(start + j) % 4]
    if (
      bytes[i] !== (i ? 2 : 1) ||
      view.getFloat32(i + 1, true) !== x ||
      view.getFloat32(i + 5, true) !== y
    )
      return false
    i += 9
  }
  return {
    commandsBlob: bytes,
    windingRule: shape.windingRule === 'ODD' ? ('EVENODD' as const) : ('NONZERO' as const)
  }
}
function isStretchLeaf(child: PixsoLayer, children: ReadonlyMap<string, PixsoLayer[]>) {
  const r = child.raw
  if (
    child.kind !== 'RECTANGLE' ||
    children.get(child.id)?.length ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    !isEqual(r.transform, identity) ||
    !guid(r.inheritFillStyleID)
  )
    return false
  return !(
    r.autoLayoutAbsolutePos ||
    r.stackMode ||
    r.visible === false ||
    r.minSize ||
    r.maxSize ||
    r.stackChildPrimarySizing ||
    r.cornerRadius ||
    r.strokeGeometry
  )
}

function sameVerticalHugLayout(m: RuntimeMessage, raw: RuntimeMessage) {
  for (const p of [m, raw]) {
    if (
      p.stackMode !== 'VERTICAL' ||
      p.stackPrimarySizing !== 'RESIZE_TO_FIT' ||
      p.stackCounterSizing !== 'FIXED' ||
      p.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
      (p.stackWrap && p.stackWrap !== 'NO_WRAP') ||
      p.minSize ||
      p.maxSize
    )
      return false
    for (const [k, v] of Object.entries(p))
      if (
        k.startsWith('stack') &&
        (!isEqual(m[k], raw[k]) || (k.toLowerCase().includes('padding') && v !== 0))
      )
        return false
  }
  return true
}

function provenStretchWidth(
  raw: RuntimeMessage,
  m: RuntimeMessage,
  r: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  const w = number(record(raw.size)?.x),
    base = number(record(m.size)?.x)
  if (
    !w ||
    !base ||
    w <= 0 ||
    base <= 0 ||
    w === base ||
    !isEqual(raw.size, { x: w, y: 1 }) ||
    !isEqual(m.size, { x: base, y: 1 }) ||
    !isEqual(m.size, r.size)
  )
    return undefined
  if (!rectangle(m, base, blobs) || !rectangle(raw, w, blobs)) return undefined
  if (
    Object.hasOwn(r, 'fillGeometry')
      ? !rectangle(r, base, blobs)
      : fieldValue(r, 'vectorData') !== undefined
  )
    return undefined
  if (
    Object.entries(r).some(([k, v]) => k.startsWith('rectangle') && k.endsWith('Radius') && v !== 0)
  )
    return undefined
  return w
}

// A path-free rectangle can follow the width of its sole parent without a
// cached outline. A style override is not evidence for a new geometry.
function canStretchWithoutOutline(m: RuntimeMessage, raw: RuntimeMessage, r: RuntimeMessage) {
  const allowed = new Set([
    'type',
    'phase',
    'guid',
    'parentIndex',
    'name',
    'size',
    'transform',
    'stackChildCounterSizing',
    'inheritFillStyleID',
    'fillPaints'
  ])
  if (Object.keys(r).some((k) => !allowed.has(k))) return false
  return ![m, raw].some(
    (p) =>
      p.variableConsumptionMap ||
      p.parameterConsumptionMap ||
      p.vectorData ||
      p.strokeGeometry ||
      p.cornerRadius
  )
}

// Vertical hug frame, fixed counter size, single stretched one-unit rectangle.
// Require both the master and the placed cache to independently prove the bounds.
export function stretchChild(
  raw: RuntimeMessage,
  master: PixsoLayer | undefined,
  children: ReadonlyMap<string, PixsoLayer[]>,
  blobs: readonly RuntimeValue[]
) {
  if (master?.kind !== 'SYMBOL' || raw.stackMode !== 'VERTICAL') return undefined
  const m = master.raw,
    items = children.get(master.id)
  if (items?.length !== 1) return undefined
  const child = items[0],
    r = child.raw
  if (!isStretchLeaf(child, children) || !sameVerticalHugLayout(m, raw)) return undefined
  const w = provenStretchWidth(raw, m, r, blobs)
  if (w === undefined) return undefined
  const symbol = record(raw.symbolData)
  if (
    !isEqual(symbol?.symbolOverrides, [
      { guidPath: path(m.guid), size: raw.size },
      { guidPath: path(r.guid), inheritFillStyleID: r.inheritFillStyleID }
    ])
  )
    return undefined
  const cache = list(raw.derivedSymbolData),
    row = record(cache[0])
  if (cache.length !== 1 || !row) return undefined
  if (isEqual(row, { guidPath: path(r.guid) })) {
    if (!canStretchWithoutOutline(m, raw, r)) return undefined
    return { id: child.id, outline: undefined }
  }
  const outline = rectangle(row, w, blobs)
  if (
    !outline ||
    !isEqual(row, {
      guidPath: path(r.guid),
      size: raw.size,
      fillGeometry: row.fillGeometry,
      ...(Object.hasOwn(row, 'transform') ? { transform: identity } : {})
    })
  )
    return undefined
  return { id: child.id, outline }
}
