import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { blob, fieldValue, list, number, record, validPath } from './wire'

const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const ownFields = [
  'guid',
  'name',
  'parentIndex',
  'phase',
  'type',
  'size',
  'transform',
  'fillPaints',
  'stackChildCounterSizing'
]
const placementFields = [
  ...ownFields,
  'frameMaskDisabled',
  'symbolData',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion'
]
const masterFields = [
  ...ownFields,
  'frameMaskDisabled',
  'overlayPositionType',
  'sharedSymbolVersion'
]
const childFields = [...ownFields, 'horizontalConstraint', 'verticalConstraint']
const only = (row: RuntimeMessage, fields: readonly string[]) =>
  Object.keys(row).every((key) => fields.includes(key))
const pureTranslation = (value: RuntimeValue | undefined) => {
  const t = record(value)
  return (
    t &&
    number(t.m02) !== undefined &&
    number(t.m12) !== undefined &&
    isEqual(t, { ...identity, m02: t.m02, m12: t.m12 })
  )
}

function box(value: RuntimeValue | undefined) {
  const point = record(value)
  const x = number(point?.x),
    y = number(point?.y)
  return x &&
    y &&
    x > 0 &&
    y > 0 &&
    Math.fround(x) === x &&
    Math.fround(y) === y &&
    isEqual(point, { x, y })
    ? { x, y }
    : undefined
}

export function exactRectangle(
  geometry: RuntimeValue | undefined,
  size: Vector,
  blobs: readonly RuntimeValue[]
) {
  const paths = list(geometry),
    path = record(paths[0])
  if (
    paths.length !== 1 ||
    path?.windingRule !== 'NONZERO' ||
    !only(path, ['blobIndex', 'windingRule'])
  )
    return false
  const bytes = blob(blobs, path.blobIndex)
  if (bytes?.length !== 46 || !validPath(bytes, true)) return false
  const { x, y } = size
  const points = [[0, 0], [x, 0], [x, y], [0, y], [0, 0], []]
  const proof = { index: 0, exact: true }
  readGeometryBlob(bytes, (op, xy) => {
    const index = proof.index
    const end = index === 5 ? GeometryCommand.CLOSE : GeometryCommand.LINE
    const expected = index === 0 ? GeometryCommand.MOVE : end
    proof.exact &&= op === expected && isEqual(xy, points[index])
    ++proof.index
  })
  return proof.exact && proof.index === 6
}

function sameRectanglePlacementFields(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage
) {
  return (
    only(raw, placementFields) &&
    only(master, masterFields) &&
    only(source, childFields) &&
    pureTranslation(raw.transform) &&
    pureTranslation(master.transform) &&
    isEqual(source.transform, identity) &&
    source.horizontalConstraint === 'SCALE' &&
    source.verticalConstraint === 'SCALE' &&
    raw.frameMaskDisabled === true &&
    master.frameMaskDisabled === true &&
    raw.name === master.name &&
    raw.stackChildCounterSizing === master.stackChildCounterSizing &&
    isEqual(raw.fillPaints, master.fillPaints) &&
    list(source.fillPaints).length > 0 &&
    list(source.fillPaints).every((p) => record(p)?.type === 'SOLID')
  )
}

/** A size claim and an exactly redundant contour for one unrounded SCALE child. */
export function rectanglePlacement(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  blobs: readonly RuntimeValue[]
): boolean {
  const placed = box(raw.size),
    base = box(master.size),
    symbol = record(raw.symbolData)
  if (
    raw.type !== 'INSTANCE' ||
    master.type !== 'SYMBOL' ||
    source.type !== 'RECTANGLE' ||
    !placed ||
    !base ||
    placed.x === base.x ||
    placed.y !== base.y ||
    !isEqual(source.size, base) ||
    !sameRectanglePlacementFields(raw, master, source) ||
    (fieldValue(raw, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3 ||
    !symbol ||
    !only(symbol, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    !isEqual(symbol.symbolID, master.guid) ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    !isEqual(symbol.symbolOverrides, [{ guidPath: { guids: [master.guid] }, size: placed }])
  )
    return false
  return hasExactRectangleCache(raw.derivedSymbolData, source.guid, placed, blobs)
}

function hasExactRectangleCache(
  derived: RuntimeValue | undefined,
  childGuid: RuntimeValue | undefined,
  placed: Vector,
  blobs: readonly RuntimeValue[]
) {
  const rows = list(derived),
    cache = record(rows[0])
  return (
    rows.length === 1 &&
    !!cache &&
    only(cache, ['guidPath', 'size', 'fillGeometry']) &&
    isEqual(cache.guidPath, { guids: [childGuid] }) &&
    isEqual(cache.size, placed) &&
    exactRectangle(cache.fillGeometry, placed, blobs)
  )
}

/** The raw path's shape is known; now prove the real rendered layers differ only in width. */
export function matchesRectanglePreview(
  master: SceneNode,
  placed: SceneNode,
  source: SceneNode,
  copy: SceneNode
): boolean {
  const bookkeeping = new Set([
    'id',
    'parentId',
    'type',
    'childIds',
    'source',
    'instanceOverrides',
    'derivedLayout'
  ])
  const same = (a: SceneNode, b: SceneNode, except: readonly string[]) =>
    (Object.keys(a) as (keyof SceneNode)[]).every(
      (key) => bookkeeping.has(key) || except.includes(key) || isEqual(a[key], b[key])
    )
  return (
    master.type === 'COMPONENT' &&
    placed.type === 'FRAME' &&
    source.type === 'RECTANGLE' &&
    copy.type === 'RECTANGLE' &&
    !source.childIds.length &&
    !copy.childIds.length &&
    source.fillGeometry.length === 0 &&
    copy.fillGeometry.length === 1 &&
    master.layoutMode === 'NONE' &&
    placed.layoutMode === 'NONE' &&
    master.height === placed.height &&
    source.height === copy.height &&
    source.width === master.width &&
    copy.width === placed.width &&
    same(master, placed, ['x', 'y', 'width']) &&
    same(source, copy, ['width', 'fillGeometry'])
  )
}
