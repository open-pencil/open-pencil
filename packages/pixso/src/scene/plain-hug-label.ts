import { isEqual, uniq } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { plainCharacterClaim, plainLabelRun } from './plain-label'
import type { PixsoVariables } from './variables'
import { blob, list, number, record, validPath } from './wire'

const identity = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const own = ['type', 'guid', 'parentIndex', 'phase', 'transform', 'size']
const rootLayout = [
  'stackMode',
  'stackSpacing',
  'stackPrimarySizing',
  'stackCounterSizing',
  'stackPrimaryAlignItems',
  'stackCounterAlignItems',
  'stackPaddingLeft',
  'stackPaddingRight',
  'stackPaddingTop',
  'stackPaddingBottom',
  'stackWrap',
  'stackCounterSpacing',
  'autoLayoutItemReverseDraw'
]
const commonRoot = [
  ...own,
  ...rootLayout,
  'name',
  'frameMaskDisabled',
  'fillPaints',
  'variableConsumptionMap'
]
const masterMetadata = ['overlayPositionType', 'sharedSymbolVersion']
const placedMetadata = [
  'symbolData',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion',
  'stackChildCounterSizing'
]
const badgeFields = [
  ...commonRoot,
  'overlayPositionType',
  'visible',
  'fillGeometry',
  'rectangleCornerRadiiIndependent',
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius'
]
const textFields = [
  ...own,
  'name',
  'fillPaints',
  'strokeAlign',
  'fontName',
  'fontSize',
  'fontVersion',
  'textAutoResize',
  'letterSpacing',
  'lineHeight',
  'textData'
]
const only = (row: RuntimeMessage, keys: readonly string[]) =>
  Object.keys(row).every((k) => keys.includes(k))
const except = <T extends object>(a: T, b: T, keys: readonly string[]) =>
  uniq([...Object.keys(a), ...Object.keys(b)]).every(
    (k) => keys.includes(k) || isEqual(a[k as keyof T], b[k as keyof T])
  )
const translation = (raw: RuntimeMessage) => {
  const t = record(raw.transform)
  return (
    number(t?.m02) !== undefined &&
    number(t?.m12) !== undefined &&
    isEqual(t, { ...identity, m02: t?.m02, m12: t?.m12 })
  )
}
const box = (value: RuntimeValue | undefined) => {
  const b = record(value),
    x = number(b?.x),
    y = number(b?.y)
  return x && y && x > 0 && y > 0 && isEqual(b, { x, y }) ? { x, y } : undefined
}
const addr = (n: RuntimeMessage) => ({ guids: [n.guid] })
const offset = (x: number, y: number) => ({ ...identity, m02: x, m12: y })
const hugs = (n: RuntimeMessage) =>
  n.stackMode === 'HORIZONTAL' &&
  n.stackPrimarySizing === 'RESIZE_TO_FIT' &&
  n.stackCounterSizing === 'RESIZE_TO_FIT' &&
  n.stackWrap === 'NO_WRAP' &&
  n.frameMaskDisabled === true

// Compare to the wire's canonical simple rounded rectangle, not arbitrary paths with
// similar bounds. A cyclic change of start point and winding-rule spelling do not
// change its one non-intersecting contour. Float32 control points vary by a few ULPs.
function roundedBox(
  value: RuntimeValue | undefined,
  blobs: readonly RuntimeValue[],
  w: number,
  h: number,
  r: number
) {
  const path = record(list(value)[0]),
    bytes = blob(blobs, path?.blobIndex)
  if (
    list(value).length !== 1 ||
    !path ||
    !only(path, ['blobIndex', 'windingRule']) ||
    !['ODD', 'NONZERO'].includes(String(path.windingRule)) ||
    !bytes ||
    !validPath(bytes, true) ||
    r <= 0 ||
    2 * r >= Math.min(w, h)
  )
    return false
  const { MOVE, LINE, CUBIC, CLOSE } = GeometryCommand
  const k = r * ((4 * (Math.SQRT2 - 1)) / 3),
    d = r - k
  const contour = [
    { from: [0, r], step: [CUBIC, 0, d, d, 0, r, 0] },
    { from: [r, 0], step: [LINE, w - r, 0] },
    { from: [w - r, 0], step: [CUBIC, w - d, 0, w, d, w, r] },
    { from: [w, r], step: [LINE, w, h - r] },
    { from: [w, h - r], step: [CUBIC, w, h - d, w - d, h, w - r, h] },
    { from: [w - r, h], step: [LINE, r, h] },
    { from: [r, h], step: [CUBIC, d, h, 0, h - d, 0, h - r] },
    { from: [0, h - r], step: [LINE, 0, r] }
  ]
  const actual: number[][] = []
  readGeometryBlob(bytes, (cmd, xy) => actual.push([cmd, ...xy]))
  if (actual.length !== 10 || !isEqual(actual.at(-1), [CLOSE])) return false
  const eq = (a: number[], b: number[]) =>
    a.length === b.length &&
    a[0] === b[0] &&
    a.slice(1).every((v, i) => Math.abs(v - b[i + 1]) <= Math.max(1, w, h) * 2e-7)
  return contour.some(
    ({ from }, start) =>
      eq(actual[0], [MOVE, ...from]) &&
      contour.every((_, i) => eq(actual[i + 1], contour[(i + start) % 8].step))
  )
}

/** Recognize an editable string and prove which boxes/paths are derived. */
export function provePlainHugLabel(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  const placed = box(raw.size),
    base = box(master.size),
    badgeBox = box(badge.size),
    sym = record(raw.symbolData)
  if (
    raw.type !== 'INSTANCE' ||
    master.type !== 'SYMBOL' ||
    label.type !== 'TEXT' ||
    badge.type !== 'FRAME' ||
    nested.type !== 'TEXT' ||
    !placed ||
    !base ||
    !badgeBox ||
    !sym ||
    !hugs(master) ||
    !hugs(badge) ||
    !only(raw, [...commonRoot, ...placedMetadata]) ||
    !only(master, [...commonRoot, ...masterMetadata]) ||
    !only(badge, badgeFields) ||
    !only(label, textFields) ||
    !only(nested, textFields) ||
    !except(raw, master, [
      'type',
      'guid',
      'parentIndex',
      'transform',
      'size',
      ...masterMetadata,
      ...placedMetadata
    ]) ||
    !translation(raw) ||
    !translation(master) ||
    !isEqual(label.transform, identity) ||
    !translation(badge) ||
    !translation(nested) ||
    !only(sym, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    !isEqual(sym.symbolID, master.guid) ||
    (sym.uniformScaleFactor ?? 1) !== 1 ||
    (raw.derivedSymbolDataLayoutVersion ?? 3) !== 3 ||
    ![undefined, 'RESIZE_TO_FIT'].includes(raw.stackChildCounterSizing as string | undefined) ||
    master.stackCounterAlignItems !== 'CENTER' ||
    !['MIN', undefined].includes(master.stackPrimaryAlignItems as string | undefined) ||
    ['Left', 'Top', 'Right', 'Bottom'].some((side) => master[`stackPadding${side}`] !== 0) ||
    !isEqual(label.size, base) ||
    badge.visible !== false ||
    label.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
    nested.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
    !master.variableConsumptionMap ||
    !badge.variableConsumptionMap ||
    list(master.fillPaints).some((p) => {
      const fill = record(p)
      return (
        !fill ||
        fill.type !== 'SOLID' ||
        fill.visible !== false ||
        !only(fill, ['type', 'visible', 'opacity', 'color', 'blendMode'])
      )
    })
  )
    return
  const radius = number(badge.rectangleTopLeftCornerRadius)
  if (
    badge.rectangleCornerRadiiIndependent !== true ||
    !radius ||
    [
      badge.rectangleTopRightCornerRadius,
      badge.rectangleBottomLeftCornerRadius,
      badge.rectangleBottomRightCornerRadius
    ].some((x) => x !== radius)
  )
    return
  const overrides = list(sym.symbolOverrides)
  const [stringRow, rootSize, visibility] = overrides.map(record)
  const badgeVisible =
    overrides.length === 3 && isEqual(visibility, { guidPath: addr(badge), visible: true })
  const claim = record(stringRow?.textData),
    text = claim && plainCharacterClaim(claim)
  if (
    !text ||
    text === record(label.textData)?.characters ||
    !stringRow ||
    !only(stringRow, ['guidPath', 'textData']) ||
    !isEqual(stringRow.guidPath, addr(label)) ||
    (!badgeVisible && overrides.length !== 2) ||
    !isEqual(rootSize, { guidPath: addr(master), size: placed })
  )
    return
  const rows = list(raw.derivedSymbolData),
    [run, root, badgeText, badgeCache] = rows.map(record)
  const layout = record(run?.textData)
  const line = record(list(layout?.baselines)[0])
  const width = number(line?.width)
  const baseWidth = number(record(list(record(label.textData)?.baselines)[0])?.width)
  const runBox = box(run?.size)
  const spacing = number(master.stackSpacing)
  if (
    rows.length !== 4 ||
    !run ||
    !layout ||
    !runBox ||
    spacing === undefined ||
    !only(
      run,
      badgeVisible
        ? ['guidPath', 'size', 'textData', 'transform']
        : ['guidPath', 'size', 'textData']
    ) ||
    !isEqual(run.guidPath, addr(label)) ||
    !isEqual(layout.layoutSize, runBox) ||
    !plainLabelRun(layout, text, label) ||
    width === undefined ||
    Math.ceil(width) !== runBox.x ||
    baseWidth === undefined ||
    Math.ceil(baseWidth) !== base.x ||
    !isEqual(root, { guidPath: addr(master) }) ||
    !isEqual(badgeText, { guidPath: addr(nested) }) ||
    !badgeCache ||
    !only(
      badgeCache,
      badgeVisible
        ? ['guidPath', 'size', 'fillGeometry', 'transform']
        : ['guidPath', 'size', 'fillGeometry']
    ) ||
    !isEqual(badgeCache.guidPath, addr(badge)) ||
    !isEqual(badgeCache.size, badgeBox) ||
    !roundedBox(badge.fillGeometry, blobs, badgeBox.x, badgeBox.y, radius) ||
    !roundedBox(badgeCache.fillGeometry, blobs, badgeBox.x, badgeBox.y, radius) ||
    record(badge.transform)?.m02 !== base.x + spacing
  )
    return
  if (!badgeVisible) {
    if (placed.y !== base.y || !isEqual(runBox, placed)) return
    return { text, ...placed, length: text.length } as const
  }

  // This is the visible variant of the same horizontal HUG composition.
  // Verify both own boxes and both flow placements; none are authored claims.
  const nestedBox = box(nested.size)
  const left = number(badge.stackPaddingLeft),
    right = number(badge.stackPaddingRight)
  const top = number(badge.stackPaddingTop),
    bottom = number(badge.stackPaddingBottom)
  if (
    !nestedBox ||
    left === undefined ||
    right === undefined ||
    top === undefined ||
    bottom === undefined ||
    [left, right, top, bottom, spacing].some((n) => n < 0) ||
    badge.stackSpacing !== 0 ||
    badge.stackPrimaryAlignItems !== 'CENTER' ||
    badge.stackCounterAlignItems !== 'CENTER' ||
    !isEqual(nested.transform, offset(left, top)) ||
    !isEqual(badgeBox, { x: left + nestedBox.x + right, y: top + nestedBox.y + bottom }) ||
    !isEqual(badge.transform, offset(base.x + spacing, 0)) ||
    runBox.y !== base.y ||
    placed.x !== runBox.x + spacing + badgeBox.x ||
    placed.y !== Math.max(runBox.y, badgeBox.y) ||
    !isEqual(run.transform, offset(0, (placed.y - runBox.y) / 2)) ||
    !isEqual(badgeCache.transform, offset(runBox.x + spacing, (placed.y - badgeBox.y) / 2))
  )
    return
  return {
    text,
    ...placed,
    length: text.length,
    badgeVisible: true as const,
    labelBox: runBox,
    labelY: (placed.y - runBox.y) / 2,
    badgeX: runBox.x + spacing,
    badgeY: (placed.y - badgeBox.y) / 2
  }
}

const identityFields = ['id', 'type', 'parentId', 'childIds', 'source', 'instanceOverrides']
const bindingFields = ['boundVariables', 'variableBindingScales']
const paddingAndRadii = [
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius'
] as const
const corners = paddingAndRadii.slice(4)

type Pair = { source: SceneNode; copy: SceneNode }
function forBoth(graph: SceneGraph, pair: Pair, map: Record<string, string>) {
  return Object.entries(map).every(([k, v]) =>
    [pair.source, pair.copy].every(
      (n) => n[k as keyof SceneNode] === graph.resolveNumberVariableForNode(n.id, v)
    )
  )
}

export function planPlainHugLabel(
  graph: SceneGraph,
  variables: PixsoVariables,
  root: Pair,
  label: Pair,
  badge: Pair,
  nested: Pair,
  rawRoot: RuntimeMessage,
  rawBadge: RuntimeMessage,
  proof: NonNullable<ReturnType<typeof provePlainHugLabel>>
) {
  const r = root.copy,
    text = label.copy,
    originalBadge = badge.source
  const shown = 'badgeVisible' in proof ? proof : undefined
  const labelBox = shown?.labelBox ?? proof
  if (
    root.source.type !== 'COMPONENT' ||
    r.type !== 'FRAME' ||
    root.source.childIds.length !== 2 ||
    r.childIds.length !== 2 ||
    root.source.primaryAxisSizing !== 'HUG' ||
    root.source.counterAxisSizing !== 'HUG' ||
    !r.visible ||
    r.width !== proof.x ||
    r.height !== proof.y ||
    !text.visible ||
    text.type !== 'TEXT' ||
    label.source.type !== 'TEXT' ||
    text.text !== proof.text ||
    text.width !== labelBox.x ||
    text.height !== labelBox.y ||
    text.x !== 0 ||
    text.y !== (shown?.labelY ?? 0) ||
    !isEqual(text.derivedLayout, { width: labelBox.x, height: labelBox.y }) ||
    text.derivedTextGlyphs?.length !== proof.length ||
    !label.source.derivedTextGlyphs?.length ||
    !!text.styleRuns.length ||
    !!text.textParagraphs.length ||
    !!label.source.styleRuns.length ||
    [badge.source, badge.copy].some((b) => b.type !== 'FRAME' || b.childIds.length !== 1) ||
    originalBadge.visible ||
    badge.copy.visible !== !!shown ||
    (shown &&
      (badge.copy.x !== shown.badgeX ||
        badge.copy.y !== shown.badgeY ||
        !isEqual(badge.copy.derivedLayout, {
          x: shown.badgeX,
          y: shown.badgeY,
          width: originalBadge.width,
          height: originalBadge.height
        }))) ||
    nested.copy.type !== 'TEXT' ||
    nested.source.type !== 'TEXT' ||
    !nested.source.derivedTextGlyphs?.length ||
    [label, nested].some(({ source, copy }) =>
      [source, copy].some(
        (n) => n.childIds.length || !n.boundVariables['fills/0/color'] || n.boundVariables.text
      )
    ) ||
    !except(root.source, r, [
      ...identityFields,
      ...bindingFields,
      'x',
      'y',
      'width',
      'layoutAlignSelf',
      ...(shown ? ['height'] : [])
    ]) ||
    !except(label.source, text, [
      ...identityFields,
      'width',
      'derivedLayout',
      'derivedTextGlyphs',
      'text',
      'autoRename',
      ...(shown ? ['y'] : [])
    ]) ||
    !except(originalBadge, badge.copy, [
      ...identityFields,
      ...bindingFields,
      'fillGeometry',
      ...(shown ? ['visible', 'x', 'y', 'derivedLayout'] : [])
    ]) ||
    !except(nested.source, nested.copy, identityFields)
  )
    return
  const gap = variables.exactLengthAliases(rawRoot, ['itemSpacing'])
  const lengths = variables.exactLengthAliases(rawBadge, [...paddingAndRadii, 'cornerRadius'])
  if (
    !gap ||
    !lengths ||
    !forBoth(graph, root, gap) ||
    root.source.boundVariables.itemSpacing !== gap.itemSpacing ||
    root.source.variableBindingScales.itemSpacing !== 1 ||
    Object.keys(r.boundVariables).length ||
    corners.some((k) => lengths[k] !== lengths.cornerRadius)
  )
    return
  // Uniform corner binding is redundant here: all four independent corners have the
  // exact same alias. Keep the four effective declarations, not a second application.
  const { cornerRadius: _duplicate, ...individual } = lengths
  if (
    !forBoth(graph, badge, individual) ||
    !originalBadge.boundVariables['fills/0/color'] ||
    !isEqual(
      originalBadge.boundVariables['fills/0/color'],
      badge.copy.boundVariables['fills/0/color']
    ) ||
    Object.entries(originalBadge.boundVariables).some(
      ([k, v]) => k !== 'fills/0/color' && individual[k] !== v
    ) ||
    Object.keys(badge.copy.boundVariables).some((k) => k !== 'fills/0/color')
  )
    return
  return { gap, individual }
}
