import { isEqual, uniq } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { fieldValue, guid, list, number, record } from './wire'

const placement = [
  'visible',
  'horizontalConstraint',
  'verticalConstraint',
  'autoLayoutAbsolutePos',
  'stackChildPrimarySizing'
]
const placementScene = [
  'visible',
  'horizontalConstraint',
  'verticalConstraint',
  'layoutPositioning',
  'primaryAxisSizing',
  'counterAxisSizing'
]
const rootDifference = new Set([
  'type',
  'guid',
  'parentIndex',
  'transform',
  'symbolData',
  'derivedSymbolData',
  'ancestorPathBeforeDeletion',
  'overlayPositionType',
  'sharedSymbolVersion',
  ...placement
])
const cacheFields = new Set([
  'size',
  'transform',
  'fillGeometry',
  'strokeGeometry',
  'strokePaddingPath',
  // Some writers duplicate a vector's effects on its same physical cache row.
  // Equality is still required below; absence differs from an explicit effect list.
  'effects'
])
const sceneIdentity = new Set(['id', 'parentId', 'childIds', 'type', 'source', 'instanceOverrides'])
const rootSceneDifference = new Set([...sceneIdentity, 'x', 'y', ...placementScene])
const known = (value: RuntimeMessage, fields: readonly string[]) =>
  Object.keys(value).every((k) => fields.includes(k))
const equalExcept = <T extends object>(a: T, b: T, except: Set<string>) =>
  uniq([...Object.keys(a), ...Object.keys(b)]).every(
    (k) => except.has(k) || isEqual(a[k as keyof T], b[k as keyof T])
  )
function translation(raw: RuntimeMessage) {
  const t = record(raw.transform)
  return (
    !!t &&
    t.m00 === 1 &&
    t.m11 === 1 &&
    t.m10 === 0 &&
    t.m01 === 0 &&
    number(t.m02) !== undefined &&
    number(t.m12) !== undefined &&
    Object.keys(t).length === 6
  )
}

function isFixedAbsolutePlacement(raw: RuntimeMessage, master: RuntimeMessage) {
  const stackMode = fieldValue(master, 'stackMode')
  return (
    (stackMode === undefined || stackMode === 'NONE') &&
    raw.autoLayoutAbsolutePos === true &&
    raw.stackChildPrimarySizing === 'FIXED' &&
    fieldValue(master, 'autoLayoutAbsolutePos') === undefined &&
    fieldValue(master, 'stackChildPrimarySizing') === undefined
  )
}

/** A unit-scale placement with exactly the master's geometry, not an approximation of it. */
export function duplicateVectorCache(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const symbol = record(raw.symbolData),
    id = guid(master.guid),
    size = record(master.size)
  if (
    raw.type !== 'INSTANCE' ||
    master.type !== 'SYMBOL' ||
    !symbol ||
    !id ||
    guid(symbol.symbolID) !== id ||
    !size ||
    ![size.x, size.y].every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0) ||
    !translation(raw) ||
    !translation(master) ||
    !equalExcept(raw, master, rootDifference) ||
    !known(symbol, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    [
      'componentPropRef',
      'componentPropDef',
      'componentPropAssignment',
      'componentPropAssignments',
      'variableConsumptionMap',
      'prototypeInteractions'
    ].some((k) => fieldValue(raw, k) !== undefined || fieldValue(master, k) !== undefined) ||
    !isFixedAbsolutePlacement(raw, master) ||
    !children.length
  )
    return false
  if (!hasFixedAbsoluteOverride(symbol, master)) return false
  return sameDirectVectorCache(raw, master, children)
}

function hasFixedAbsoluteOverride(symbol: RuntimeMessage, master: RuntimeMessage) {
  const overrides = list(symbol.symbolOverrides),
    root = record(overrides[0])
  return (
    overrides.length === 1 &&
    !!root &&
    isEqual(root, {
      guidPath: { guids: [master.guid] },
      autoLayoutAbsolutePos: true,
      stackChildPrimarySizing: 'FIXED'
    })
  )
}

function repeatsVectorLeaf(patch: RuntimeMessage, source: RuntimeMessage) {
  if (!isEqual(patch.guidPath, { guids: [source.guid] })) return false
  for (const [field, value] of Object.entries(patch)) {
    if (field === 'guidPath') continue
    if (!cacheFields.has(field)) return false
    const original = fieldValue(source, field)
    if (
      !isEqual(value, original) &&
      !(field === 'fillGeometry' && original === undefined && isEqual(value, []))
    )
      return false
  }
  return true
}

/** Resolve every cached address and prove it repeats a source leaf exactly. */
export function sameDirectVectorCache(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const id = guid(master.guid),
    size = record(master.size)
  if (!id || !size || !children.length) return false
  const byId = new Map(children.map((row) => [guid(row.guid), row]))
  if (
    byId.size !== children.length ||
    byId.has(undefined) ||
    byId.has(id) ||
    children.some((n) => n.type !== 'VECTOR')
  )
    return false
  const found = new Set<string>()
  for (const row of list(raw.derivedSymbolData)) {
    const patch = record(row),
      path = list(record(patch?.guidPath)?.guids),
      key = guid(path[0])
    if (!patch || !key || path.length !== 1 || found.has(key)) return false
    found.add(key)
    if (key === id) {
      if (
        !isEqual(patch, { guidPath: { guids: [master.guid] }, size }) &&
        !isEqual(patch, { guidPath: { guids: [master.guid] } })
      )
        return false
      continue
    }
    const source = byId.get(key)
    if (!source || !repeatsVectorLeaf(patch, source)) return false
  }
  return [...byId.keys()].every((id) => id !== undefined && found.has(id))
}

export function matchesDuplicateVectorPreview(
  master: SceneNode,
  placed: SceneNode,
  pairs: readonly { source: SceneNode; copy: SceneNode }[]
) {
  return (
    master.type === 'COMPONENT' &&
    placed.type === 'FRAME' &&
    master.childIds.length === pairs.length &&
    placed.childIds.length === pairs.length &&
    equalExcept(master, placed, rootSceneDifference) &&
    pairs.every(
      ({ source, copy }) =>
        source.type === 'VECTOR' &&
        copy.type === 'VECTOR' &&
        source.childIds.length === 0 &&
        copy.childIds.length === 0 &&
        equalExcept(source, copy, sceneIdentity)
    )
  )
}
