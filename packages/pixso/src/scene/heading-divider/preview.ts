import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode as N } from '@open-pencil/scene-graph'

import type { HeadingDividerContext } from '../heading-divider'
import type { HeadingWireProof } from './wire'

const ignored = new Set(['id', 'type', 'parentId', 'childIds', 'source', 'instanceOverrides'])
const share = (a: N, b: N, extras: readonly string[] = []) =>
  (Object.keys(a) as (keyof N)[]).every(
    (k) => ignored.has(k) || extras.includes(k) || isEqual(a[k], b[k])
  )
const sameLayoutBindings = (
  g: SceneGraph,
  a: N,
  b: N,
  fields: readonly (
    | 'itemSpacing'
    | 'paddingTop'
    | 'paddingBottom'
    | 'paddingLeft'
    | 'paddingRight'
  )[]
) => {
  const bindings = { ...b.boundVariables },
    scales = { ...b.variableBindingScales }
  for (const key of fields) {
    const id = a.boundVariables[key]
    if (
      !id ||
      bindings[key] ||
      a.variableBindingScales[key] !== 1 ||
      a[key] !== b[key] ||
      g.resolveNumberVariableForNode(a.id, id) !== a[key] ||
      g.resolveNumberVariableForNode(b.id, id) !== b[key]
    )
      return undefined
    bindings[key] = id
    scales[key] = 1
  }
  if (!isEqual(a.boundVariables, bindings) || !isEqual(a.variableBindingScales, scales))
    return undefined
  return { boundVariables: bindings, variableBindingScales: scales }
}

const paddingFields = ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'] as const
const cornerFields = [
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius'
] as const

// Equal numeric radii alone cannot prove inheritance. Match every declaration,
// including the redundant uniform alias, and resolve it in both node contexts.
function visibleRadiusPlan(ctx: HeadingDividerContext, raw: R, source: N, copy: N) {
  const aliases = ctx.variables.exactLengthAliases(raw, [
    ...paddingFields,
    ...cornerFields,
    'cornerRadius'
  ])
  if (!aliases || !cornerFields.every((k) => aliases[k] === aliases.cornerRadius)) return undefined
  for (const k of [...paddingFields, ...cornerFields]) {
    if (
      [source, copy].some((n) => ctx.graph.resolveNumberVariableForNode(n.id, aliases[k]) !== n[k])
    )
      return undefined
  }
  if (
    paddingFields.some((k) => source.boundVariables[k] !== aliases[k]) ||
    [...cornerFields, 'cornerRadius'].some(
      (k) => source.boundVariables[k] || copy.boundVariables[k]
    )
  )
    return undefined
  // FIG needs only the independent corners; applying the uniform alias would
  // duplicate the same declaration and risk overriding independent geometry.
  const ids = Object.fromEntries(cornerFields.map((k) => [k, aliases[k]]))
  const scales = Object.fromEntries(cornerFields.map((k) => [k, 1]))
  const binding = (n: N) => ({
    boundVariables: { ...n.boundVariables, ...ids },
    variableBindingScales: { ...n.variableBindingScales, ...scales }
  })
  return { copy: binding(copy), source: () => ctx.graph.updateNode(source.id, binding(source)) }
}

function headingSceneNodes(ctx: HeadingDividerContext, n: N, { m, children }: HeadingWireProof) {
  const g = ctx.graph
  const { row, div, title, badge, label } = children
  const master = g.getNode(ctx.nodeIds.get(m.id) ?? '')
  const top = g.getChildren(n.id),
    rn = top.at(0),
    dn = top.at(1),
    rowChildren = rn ? g.getChildren(rn.id) : [],
    tn = rowChildren.at(0),
    hn = rowChildren.at(1),
    kn = hn && g.getChildren(hn.id).at(0)
  const sources = [row, div, title, badge, label].map((layer) =>
    g.getNode(ctx.nodeIds.get(layer.id) ?? '')
  )
  const [rs, ds, ts, hs, ks] = sources
  if (
    master?.type !== 'COMPONENT' ||
    !rs ||
    !ds ||
    !ts ||
    !hs ||
    !ks ||
    !rn ||
    !dn ||
    !tn ||
    !hn ||
    !kn
  )
    return undefined
  return { master, rs, ds, ts, hs, ks, rn, dn, tn, hn, kn }
}

type HeadingSceneNodes = NonNullable<ReturnType<typeof headingSceneNodes>>

function matchesHeadingTree(
  n: N,
  { master, rs, ds, ts, hs, ks, rn, dn, tn, hn, kn }: HeadingSceneNodes
) {
  if (
    master.childIds.length !== 2 ||
    n.childIds.length !== 2 ||
    rs.childIds.length !== 2 ||
    rn.childIds.length !== 2 ||
    hs.childIds.length !== 1 ||
    hn.childIds.length !== 1 ||
    !isEqual(master.childIds, [rs.id, ds.id]) ||
    !isEqual(rs.childIds, [ts.id, hs.id]) ||
    !isEqual(hs.childIds, [ks.id])
  )
    return false
  const pairs = [
    [rs, rn, 'FRAME'],
    [ds, dn, 'RECTANGLE'],
    [ts, tn, 'TEXT'],
    [hs, hn, 'FRAME'],
    [ks, kn, 'TEXT']
  ] as const
  return !pairs.some(([s, c, type]) => s.type !== type || c.type !== type || c.componentId)
}

function matchesHeadingRoot(n: N, master: N, { b, placed }: HeadingWireProof) {
  if (
    n.layoutMode !== 'VERTICAL' ||
    n.primaryAxisSizing !== 'HUG' ||
    n.counterAxisSizing !== 'FIXED' ||
    n.width !== b.x ||
    n.height !== b.y ||
    !share(master, n, ['x', 'y', 'width', 'layoutAlignSelf']) ||
    n.layoutAlignSelf !== (placed.stackChildCounterSizing === 'RESIZE_TO_FIT' ? 'STRETCH' : 'AUTO')
  )
    return false
  return true
}

function matchesHeadingRow({ rs, rn, ds, dn }: HeadingSceneNodes, { b }: HeadingWireProof) {
  return !(
    rn.layoutAlignSelf !== 'STRETCH' ||
    dn.layoutAlignSelf !== 'STRETCH' ||
    rn.width !== b.x ||
    dn.width !== b.x ||
    !share(rs, rn, ['width', 'boundVariables', 'variableBindingScales']) ||
    !share(ds, dn, ['width', 'fillGeometry']) ||
    ds.fillGeometry.length ||
    dn.fillGeometry.length !== 1
  )
}

function matchesHeadingBadge(
  { hs, hn, ks, kn, tn }: HeadingSceneNodes,
  { shown, badgeBox, badgeX, badgeY }: HeadingWireProof
) {
  return !(
    !share(hs, hn, [
      'fillGeometry',
      'boundVariables',
      'variableBindingScales',
      ...(shown ? ['visible', 'x', 'y', 'derivedLayout'] : [])
    ]) ||
    hs.fillGeometry.length !== 1 ||
    hn.fillGeometry.length !== 1 ||
    hn.visible !== shown ||
    (shown &&
      (hn.x !== badgeX ||
        hn.y !== badgeY ||
        !tn.visible ||
        !kn.visible ||
        !ks.derivedTextGlyphs?.length ||
        !isEqual(hn.derivedLayout, {
          x: badgeX,
          y: badgeY,
          width: badgeBox.x,
          height: badgeBox.y
        }))) ||
    !share(ks, kn)
  )
}

function matchesHeadingText({ ts, tn }: HeadingSceneNodes, { proof }: HeadingWireProof) {
  if (
    !ts.textStyleId ||
    ts.textStyleId !== tn.textStyleId ||
    tn.text !== proof.text ||
    tn.width !== proof.width ||
    tn.height !== proof.height ||
    tn.derivedTextGlyphs?.length !== proof.glyphs ||
    !ts.derivedTextGlyphs?.length ||
    ts.styleRuns.length ||
    tn.styleRuns.length ||
    ts.textParagraphs.length ||
    tn.textParagraphs.length ||
    ts.boundVariables.text ||
    tn.boundVariables.text ||
    !share(ts, tn, ['width', 'text', 'autoRename', 'derivedLayout', 'derivedTextGlyphs'])
  )
    return false
  return true
}

export function headingSceneProof(ctx: HeadingDividerContext, n: N, wire: HeadingWireProof) {
  const nodes = headingSceneNodes(ctx, n, wire)
  if (!nodes || !matchesHeadingTree(n, nodes)) return 'scene-structure'
  if (
    !matchesHeadingRoot(n, nodes.master, wire) ||
    !matchesHeadingRow(nodes, wire) ||
    !matchesHeadingBadge(nodes, wire)
  )
    return 'scene-layout'
  const { rs, rn, hs, hn } = nodes
  const { shown, children } = wire
  const g = ctx.graph
  const h = children.badge.raw
  const rowBinding = sameLayoutBindings(g, rs, rn, ['itemSpacing'])
  const badgeBindings = sameLayoutBindings(g, hs, hn, paddingFields)
  const radii = shown ? visibleRadiusPlan(ctx, h, hs, hn) : undefined
  if (!rowBinding || !badgeBindings || (shown && !radii)) return 'scene-bindings'
  if (!matchesHeadingText(nodes, wire)) return 'scene-text'
  return { nodes, rowBinding, badgeBindings, radii }
}
