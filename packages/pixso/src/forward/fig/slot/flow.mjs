// Verify one placed linear boundary. Only existing, independently sized boxes
// enter this check. Do not write Taffy output over a saved source placement.
import { isDeepStrictEqual } from 'node:util'

import { nodeChangeToProps } from '@open-pencil/fig/node-change'
import { SceneGraph } from '@open-pencil/scene-graph'
import { inLayoutFlow } from '@open-pencil/scene-graph/layout'

const distance = {
  STACK_PADDING_TOP: 'paddingTop',
  STACK_PADDING_BOTTOM: 'paddingBottom',
  STACK_PADDING_LEFT: 'paddingLeft',
  STACK_PADDING_RIGHT: 'paddingRight',
  STACK_SPACING: 'itemSpacing',
  STACK_COUNTER_SPACING: 'counterAxisSpacing'
}
const same = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.fround(a) === Math.fround(b)
const sizeMatches = (a, b) => same(a?.x, b?.x) && same(a?.y, b?.y)
const finiteBox = ({ size, transform: t }) =>
  size?.x >= 0 &&
  size.y >= 0 &&
  [size.x, size.y, t?.m02, t?.m12].every(Number.isFinite) &&
  t.m00 === 1 &&
  t.m01 === 0 &&
  t.m10 === 0 &&
  t.m11 === 1
const unchangedText = (n, r) =>
  n.textAutoResize === 'WIDTH_AND_HEIGHT' &&
  typeof r.textData?.characters === 'string' &&
  sizeMatches(n.size, n.derivedTextData?.layoutSize) &&
  sizeMatches(n.size, r.derivedTextData?.layoutSize) &&
  !n.derivedTextData?.isDirty &&
  !r.derivedTextData?.isDirty &&
  [
    'textData',
    'fontName',
    'fontSize',
    'letterSpacing',
    'lineHeight',
    'textCase',
    'paragraphSpacing',
    'textAutoResize'
  ].every((k) => isDeepStrictEqual(r[k], n[k]))

function outsideFlow(node) {
  return node.visible === false || node.stackPositioning === 'ABSOLUTE'
}

function hasFixedSourceExtent(placed, source) {
  return (
    !placed.stackChildPrimaryGrow &&
    placed.stackChildAlignSelf !== 'STRETCH' &&
    !placed.targetAspectRatio &&
    !placed.preserveRatio &&
    sizeMatches(placed.size, source.size)
  )
}

// A child with a saved occurrence size is measured. For all other visible
// children support only an unchanged source extent, never an inferred grow.
function basis(child, raw, saved) {
  const p = child.properties
  if (!raw || !finiteBox(p)) return 'invalid-child-box'
  if (outsideFlow(p)) return sizeMatches(p.size, raw.size) || saved ? null : 'changed-inactive-size'
  if (saved) return null
  if (!hasFixedSourceExtent(p, raw)) return 'unproven-extent'
  if (p.type === 'TEXT' && !unchangedText(p, raw)) return 'unmeasured-text'
  if (!['TEXT', 'FRAME', 'INSTANCE', 'RECTANGLE'].includes(p.type)) return 'unsupported-child'
  if (
    p.type === 'INSTANCE' &&
    child.mainComponentId !==
      `${raw.symbolData?.symbolID?.sessionID}:${raw.symbolData?.symbolID?.localID}`
  )
    return 'swapped-extent'
  return null
}

function isVerticalStretchBoundary(outer, current, master) {
  const p = current.properties,
    inner = current.children[0]
  return (
    master?.type === 'SYMBOL' &&
    outer?.children.length === 1 &&
    current.children.length === 1 &&
    (current.layoutScale ?? 1) === 1 &&
    outer.properties.stackMode === 'VERTICAL' &&
    p.stackMode === 'VERTICAL' &&
    master.stackMode === 'VERTICAL' &&
    p.stackChildAlignSelf === 'STRETCH' &&
    inner.properties.stackChildAlignSelf === 'STRETCH' &&
    p.visible !== false &&
    inner.properties.visible !== false &&
    p.stackPositioning !== 'ABSOLUTE' &&
    inner.properties.stackPositioning !== 'ABSOLUTE'
  )
}

function matchesSelectedGeometry(placed, inner, raw, master, originalChild) {
  // The occurrence interpreter can already apply the selected component's
  // extent on one axis. Neither axis may contain a third, unexplained size.
  return (
    ['x', 'y'].every(
      (axis) =>
        same(placed.size?.[axis], raw?.size?.[axis]) ||
        same(placed.size?.[axis], master.size?.[axis])
    ) &&
    isDeepStrictEqual(master.transform, placed.transform) &&
    isDeepStrictEqual(master.size, inner.size) &&
    isDeepStrictEqual(master.size, originalChild?.size) &&
    !isDeepStrictEqual(master.size, placed.size)
  )
}

// A stretched, single-child content frame can carry its actual placed box
// independently of the placeholder. Require both layout boundaries to agree.
export function selectedBox(current, chain, { raw, master, originalChild, resolvePath, options }) {
  const p = current.properties,
    outer = chain.at(-1),
    inner = current.children[0]
  if (!isVerticalStretchBoundary(outer, current, master)) return undefined
  if (!matchesSelectedGeometry(p, inner.properties, raw, master, originalChild)) return undefined
  for (const scope of [...chain, current])
    for (const claim of scope.propertyClaims) {
      if (!claim.properties.size) continue
      try {
        if (resolvePath(scope, claim.path) === current) return undefined
      } catch {
        return undefined
      }
    }
  const candidate = { ...p, size: master.size }
  const fields = (n) => (n === current ? candidate : n.properties)
  const check = (parent, ancestors, expected) =>
    flowWitness(parent, {
      ...options(ancestors),
      fields,
      saved: (child) => child === expected
    })
  const outside = check(outer, chain, current),
    inside = check(current, [...chain, current], inner)
  if (outside.active?.length !== 1 || inside.active?.length !== 1) return undefined
  return {
    candidate,
    evidence: {
      master: current.mainComponentId,
      before: p.size,
      after: candidate.size,
      outside: outside.active,
      inside: inside.active
    }
  }
}

function checkBoundDistances(parent, properties, projected, bindings, resolve) {
  for (const entry of bindings(properties)) {
    const field = distance[entry.variableField]
    if (!field || !Object.hasOwn(entry, 'variableData')) continue
    try {
      const value = resolve(entry.variableData) * (parent.variableBindingScales?.[field] ?? 1)
      if (!same(projected[field], value))
        return { error: 'distance-mismatch', field, stored: projected[field], resolved: value }
    } catch (error) {
      return { error: 'distance-unresolved', field, detail: error.message }
    }
  }
  return undefined
}

function flowBoxType(child, n) {
  if (outsideFlow(n) || n.type !== 'BOOLEAN_OPERATION' || child.children.length) return 'RECTANGLE'
  // Without operands, only a finite saved fill can put a boolean in flow.
  // This witness has no blobs with which to validate that fill.
  if (n.fillGeometry?.length && (n.size.x > 0 || n.size.y > 0)) return null
  return 'BOOLEAN_OPERATION'
}

export function flowWitness(
  parent,
  { byId, saved, bindings, resolve, computeLayout, fields = (n) => n.properties }
) {
  const p = fields(parent)
  if (
    !['HORIZONTAL', 'VERTICAL'].includes(p.stackMode) ||
    p.stackWrap === 'WRAP' ||
    p.bordersTakeSpace ||
    p.stackCounterAlignItems === 'BASELINE' ||
    !finiteBox(p)
  )
    return { error: 'unsupported-container' }
  const graph = new SceneGraph()
  const {
    nodeType: _nodeType,
    derivedLayout: _derivedLayout,
    ...projected
  } = nodeChangeToProps(p, [], 'occurrence')
  const distanceError = checkBoundDistances(parent, p, projected, bindings, resolve)
  if (distanceError) return distanceError
  // The recorded outer box is the placement constraint, not an intrinsic
  // measurement. These scratch rectangles exist only for the boundary solve.
  const root = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...projected,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const tests = []
  for (const child of parent.children) {
    const n = fields(child),
      raw = byId.get(child.sourceId)
    const error = basis({ ...child, properties: n }, raw, saved(child))
    if (error) return { error, child: child.sourceId }
    const {
      nodeType: _nodeType,
      derivedLayout: _derivedLayout,
      ...attrs
    } = nodeChangeToProps(n, [], 'occurrence')
    const type = flowBoxType(child, n)
    if (!type) return { error: 'unverified-boolean-fill', child: child.sourceId }
    const kid = graph.createNode(type, root.id, {
      ...attrs,
      layoutMode: 'NONE',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    tests.push([child, kid])
  }
  computeLayout(graph, root.id)
  if (!same(root.width, p.size.x) || !same(root.height, p.size.y))
    return { error: 'changed-parent-size' }
  const active = []
  for (const [child, kid] of tests) {
    const n = fields(child)
    if (!inLayoutFlow(kid)) continue
    const placed = [n.transform.m02, n.transform.m12, n.size.x, n.size.y],
      solved = [kid.x, kid.y, kid.width, kid.height]
    if (!placed.every((v, i) => same(v, solved[i])))
      return { error: 'sibling-moved', child: child.sourceId, placed, solved }
    active.push({ id: child.sourceId, solved })
  }
  return { active }
}
