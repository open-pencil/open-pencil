import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { blob, list, number, record, validPath } from './wire'

// A placed leaf may be constrained inside its own parent. Its authored size
// still belongs to the instance, even at the master's current dimensions.
const metadata = new Set([
  'type',
  'guid',
  'parentIndex',
  'transform',
  'symbolData',
  'componentKey',
  'sharedSymbolVersion',
  'isSymbolPublishable',
  'overlayPositionType',
  'sourceLibraryKey',
  'overrideKey',
  'publishID',
  'userFacingVersion',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion',
  'horizontalConstraint',
  'verticalConstraint'
])
const placement = new Set([
  'id',
  'parentId',
  'type',
  'source',
  'x',
  'y',
  'horizontalConstraint',
  'verticalConstraint'
])
const constraints = new Set(['MIN', 'MAX', 'CENTER', 'SCALE', 'STRETCH'])

function validLeafGeometry(raw: RuntimeMessage, blobs: readonly RuntimeValue[]) {
  for (const field of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath']) {
    if (raw[field] !== undefined && !Array.isArray(raw[field])) return false
    for (const item of list(raw[field])) {
      const path = record(item),
        bytes = blob(blobs, path?.blobIndex)
      if (
        !path ||
        !bytes ||
        !validPath(bytes, true) ||
        !['NONZERO', 'ODD'].includes(String(path.windingRule)) ||
        Object.keys(path).some((k) => k !== 'blobIndex' && k !== 'windingRule')
      )
        return false
    }
  }
  return true
}

function validLeaf(raw: RuntimeMessage, blobs: readonly RuntimeValue[]) {
  if (raw.stackMode !== undefined && raw.stackMode !== 'NONE') return false
  for (const key of [
    'componentPropDef',
    'componentPropRef',
    'componentPropAssignment',
    'componentPropAssignments',
    'derivedSymbolData'
  ]) {
    if (raw[key] !== undefined && !isEqual(raw[key], [])) return false
  }
  for (const field of ['horizontalConstraint', 'verticalConstraint']) {
    const value = raw[field]
    if (value !== undefined && (typeof value !== 'string' || !constraints.has(value))) return false
  }
  if (!validLeafGeometry(raw, blobs)) return false
  const t = record(raw.transform)
  return (
    raw.transform === undefined ||
    (!!t &&
      t.m00 === 1 &&
      t.m11 === 1 &&
      t.m01 === 0 &&
      t.m10 === 0 &&
      number(t.m02) !== undefined &&
      number(t.m12) !== undefined)
  )
}

export function fixedLeaf(
  raw: RuntimeMessage,
  base: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  const size = record(raw.size),
    symbol = record(raw.symbolData)
  if (
    !size ||
    !(Number(number(size.x)) > 0 && Number(number(size.y)) > 0) ||
    !isEqual(size, { x: size.x, y: size.y })
  )
    return false
  if (
    base.type !== 'SYMBOL' ||
    base.symbolData !== undefined ||
    raw.overriddenSymbolID !== undefined ||
    !symbol ||
    (symbol.uniformScaleFactor ?? 1) !== 1
  )
    return false
  if (!isEqual(symbol.symbolOverrides, [{ guidPath: { guids: [base.guid] }, size }])) return false
  for (const key of new Set([...Object.keys(raw), ...Object.keys(base)]))
    if (!metadata.has(key) && !isEqual(raw[key], base[key])) return false
  return validLeaf(raw, blobs) && validLeaf(base, blobs)
}

export function sameFixedLeaf(node: SceneNode, master: SceneNode, base: RuntimeMessage) {
  if (master.childIds.length || node.childIds.length) return false
  if (
    (base.inheritFillStyleID && !master.fillStyleId) ||
    (base.inheritStrokeStyleID && !master.strokeStyleId)
  )
    return false
  for (const [key, field] of [
    ['fillPaints', 'fills'],
    ['strokePaints', 'strokes']
  ] as const) {
    if (
      list(base[key]).length !== master[field].length ||
      list(base[key]).some(
        (p, i) => record(p)?.colorVar && !master.boundVariables[`${field}/${i}/color`]
      )
    )
      return false
  }
  return (Object.keys(master) as (keyof SceneNode)[]).every(
    (k) => placement.has(k) || isEqual(node[k], master[k])
  )
}
