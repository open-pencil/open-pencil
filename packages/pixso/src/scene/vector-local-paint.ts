import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { provenVectorRoot, rootWidthAlias } from './unit-vector'
import type { PixsoVariables } from './variables'
import { color, fieldValue, guid, list, record } from './wire'

const pathOf = (r: RuntimeMessage) => list(record(r.guidPath)?.guids)
const keys = new Set(['guidPath', 'fillPaints', 'strokePaints', 'inheritFillStyleID'])
const lists = ['fills', 'strokes'] as const
type List = (typeof lists)[number]
type Plans = Partial<Record<List, RuntimeMessage | null>>

function paintClaim(value: RuntimeValue | undefined) {
  const paints = list(value),
    p = record(paints[0]),
    v = record(p?.colorVar),
    c = color(p?.color)
  if (
    paints.length !== 1 ||
    !p ||
    !v ||
    c?.a !== 1 ||
    p.type !== 'SOLID' ||
    p.visible !== true ||
    p.opacity !== 1 ||
    p.blendMode !== 'NORMAL' ||
    Object.keys(p).some(
      (k) => !['type', 'color', 'colorVar', 'visible', 'opacity', 'blendMode'].includes(k)
    )
  )
    return undefined
  const alias = record(record(v.value)?.alias)
  if (
    Object.keys(v).length !== 3 ||
    v.dataType !== 'ALIAS' ||
    v.resolvedDataType !== 'COLOR' ||
    !alias ||
    !guid(alias.guid) ||
    Object.keys(alias).length !== 1
  )
    return undefined
  return p
}

function childPaintPlan(row: RuntimeMessage): Plans | undefined {
  if (Object.keys(row).some((k) => !keys.has(k))) return undefined
  const plan: Plans = {}
  if (Object.hasOwn(row, 'strokePaints')) {
    const p = paintClaim(row.strokePaints)
    if (!p) return undefined
    plan.strokes = p
  }
  if (Object.hasOwn(row, 'fillPaints')) {
    if (isEqual(row.fillPaints, [])) plan.fills = null
    else {
      const p = paintClaim(row.fillPaints)
      if (!p) return undefined
      plan.fills = p
    }
  }
  const style = fieldValue(row, 'inheritFillStyleID')
  if (
    style !== undefined &&
    (!Object.hasOwn(plan, 'fills') || !['0:0', '4294967295:4294967295'].includes(guid(style) ?? ''))
  )
    return undefined
  return Object.keys(plan).length ? plan : undefined
}

/** Paint claims do not grant any authority over the vector cache or root dimensions. */
export function vectorPaintClaims(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const base = provenVectorRoot(raw, master, children)
  if (!base) return undefined
  const authors = list(base.symbol.symbolOverrides)
  const map = new Map<string, Plans>(),
    rootRows: RuntimeValue[] = []
  const childIds = new Set(children.map((c) => guid(c.guid)))
  for (const row of authors) {
    const r = record(row)
    if (!r) return undefined
    const ids = pathOf(r),
      id = guid(ids[0])
    if (!id || ids.length !== 1 || map.has(id)) return undefined
    if (id === guid(master.guid)) {
      rootRows.push(row)
      continue
    }
    if (!childIds.has(id)) return undefined
    const plan = childPaintPlan(r)
    if (!plan) return undefined
    map.set(id, plan)
  }
  if (!map.size || rootRows.length > 1) return undefined
  if (rootRows.length) {
    if (
      !rootWidthAlias(
        { ...raw, symbolData: { ...base.symbol, symbolOverrides: rootRows } },
        master,
        children
      )
    )
      return undefined
  } else if (fieldValue(raw, 'variableConsumptionMap') !== undefined) return undefined
  return {
    width: base.width,
    masterPreset: base.masterPreset,
    widthBinding: rootRows.length === 1,
    children: map
  }
}

function matchesLocalPaint(
  graph: SceneGraph,
  variables: PixsoVariables,
  source: SceneNode,
  copy: SceneNode,
  list: List,
  raw: RuntimeMessage,
  binding: string
) {
  const paint = copy[list].at(0)
  const alias = raw.colorVar && variables.localColorAlias(raw.colorVar)
  const resolved = alias && graph.resolveColorVariableForNode(copy.id, alias)
  if (
    !alias ||
    !resolved ||
    !paint ||
    copy[list].length !== 1 ||
    copy.boundVariables[binding] !== alias ||
    resolved.a !== 1 ||
    paint.type !== 'SOLID' ||
    !paint.visible ||
    paint.opacity !== 1 ||
    !isEqual(paint.color, resolved)
  )
    return false
  if (list !== 'strokes') return true
  const old = source.strokes.at(0)
  return (
    !!old &&
    source.strokes.length === 1 &&
    isEqual(
      omit(paint, ['type', 'color', 'opacity', 'visible']),
      omit(old, ['type', 'color', 'opacity', 'visible'])
    )
  )
}

/** Compare all non-paint data normally, and prove each claimed paint in its actual mode. */
export function compareVectorPaint(
  graph: SceneGraph,
  variables: PixsoVariables,
  source: SceneNode,
  copy: SceneNode,
  plan: Plans | undefined
) {
  if (!plan) return { view: copy, claims: [] as string[] }
  const view = { ...copy, boundVariables: { ...copy.boundVariables } },
    claims: string[] = []
  for (const list of lists) {
    if (!Object.hasOwn(plan, list)) continue
    const raw = plan[list],
      style = list === 'fills' ? 'fillStyleId' : 'strokeStyleId'
    if (copy[style]) return undefined
    const binding = `${list}/0/color`
    if (raw) {
      if (!matchesLocalPaint(graph, variables, source, copy, list, raw, binding)) return undefined
    } else if (
      list !== 'fills' ||
      copy.fills.length ||
      Object.keys(copy.boundVariables).some((k) => k.startsWith('fills/'))
    )
      return undefined
    // Compare untouched bindings and geometry after independently proving the authorial paint.
    const entries = Object.entries(view.boundVariables)
    const prefix = `${list}/`
    if (raw && entries.some(([key]) => key.startsWith(prefix) && key !== binding)) return undefined
    view.boundVariables = Object.fromEntries(entries.filter(([key]) => !key.startsWith(prefix)))
    for (const [key, value] of Object.entries(source.boundVariables))
      if (key.startsWith(`${list}/`)) view.boundVariables[key] = value
    if (list === 'fills') view.fills = source.fills
    else view.strokes = source.strokes
    view[style] = source[style]
    claims.push(list, style, 'boundVariables')
  }
  return { view, claims }
}
