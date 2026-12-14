import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { provenVectorRoot, rootWidthAlias } from './unit-vector'
import type { PixsoVariables } from './variables'
import { color, guid, list, record } from './wire'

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
    !c ||
    c.a !== 1 ||
    p.type !== 'SOLID' ||
    p.visible !== true ||
    p.opacity !== 1 ||
    p.blendMode !== 'NORMAL' ||
    Object.keys(p).some(
      (k) => !['type', 'color', 'colorVar', 'visible', 'opacity', 'blendMode'].includes(k)
    )
  )
    return
  const alias = record(record(v.value)?.alias)
  if (
    Object.keys(v).length !== 3 ||
    v.dataType !== 'ALIAS' ||
    v.resolvedDataType !== 'COLOR' ||
    !alias ||
    !guid(alias.guid) ||
    Object.keys(alias).length !== 1
  )
    return
  return p
}

/** Paint claims do not grant any authority over the vector cache or root dimensions. */
export function vectorPaintClaims(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  children: readonly RuntimeMessage[]
) {
  const base = provenVectorRoot(raw, master, children)
  if (!base) return
  const authors = list(base.symbol.symbolOverrides)
  const map = new Map<string, Plans>(),
    rootRows: RuntimeValue[] = []
  const childIds = new Set(children.map((c) => guid(c.guid)))
  for (const row of authors) {
    const r = record(row)
    if (!r) return
    const ids = pathOf(r),
      id = guid(ids[0])
    if (!id || ids.length !== 1 || map.has(id)) return
    if (id === guid(master.guid)) {
      rootRows.push(row)
      continue
    }
    if (!childIds.has(id) || Object.keys(r).some((k) => !keys.has(k))) return
    const plan: Plans = {}
    if (Object.hasOwn(r, 'strokePaints')) {
      const p = paintClaim(r.strokePaints)
      if (!p) return
      plan.strokes = p
    }
    if (Object.hasOwn(r, 'fillPaints')) {
      if (isEqual(r.fillPaints, [])) plan.fills = null
      else {
        const p = paintClaim(r.fillPaints)
        if (!p) return
        plan.fills = p
      }
    }
    if (
      r.inheritFillStyleID !== undefined &&
      (!Object.hasOwn(plan, 'fills') ||
        !['0:0', '4294967295:4294967295'].includes(guid(r.inheritFillStyleID) ?? ''))
    )
      return
    if (!Object.keys(plan).length) return
    map.set(id, plan)
  }
  if (!map.size || rootRows.length > 1) return
  if (rootRows.length) {
    if (
      !rootWidthAlias(
        { ...raw, symbolData: { ...base.symbol, symbolOverrides: rootRows } },
        master,
        children
      )
    )
      return
  } else if (raw.variableConsumptionMap !== undefined) return
  return {
    width: base.width,
    masterPreset: base.masterPreset,
    widthBinding: rootRows.length === 1,
    children: map
  }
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
      paint = copy[list][0],
      style = list === 'fills' ? 'fillStyleId' : 'strokeStyleId'
    if (copy[style]) return
    const binding = `${list}/0/color`
    if (raw) {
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
        return
      if (list === 'strokes') {
        const old = source.strokes[0]
        if (
          !old ||
          source.strokes.length !== 1 ||
          !isEqual(
            omit(paint, ['type', 'color', 'opacity', 'visible']),
            omit(old, ['type', 'color', 'opacity', 'visible'])
          )
        )
          return
      }
    } else if (
      list !== 'fills' ||
      copy.fills.length ||
      Object.keys(copy.boundVariables).some((k) => k.startsWith('fills/'))
    )
      return
    // Compare untouched bindings and geometry after independently proving the authorial paint.
    const entries = Object.entries(view.boundVariables)
    const prefix = `${list}/`
    if (raw && entries.some(([key]) => key.startsWith(prefix) && key !== binding)) return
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
