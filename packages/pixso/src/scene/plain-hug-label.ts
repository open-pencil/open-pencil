import { isEqual, uniq } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { badgeRadius, roundedBox } from './plain-hug-label/contour'
import { plainCharacterClaim, plainLabelRun } from './plain-label'
import type { PixsoVariables } from './variables'
import { fieldValue, list, number, record } from './wire'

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

function hugLabelBoxes(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage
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
    !sym
  )
    return undefined
  if (!matchesHugFields(raw, master, label, badge, nested)) return undefined
  if (!matchesHugPlacement(raw, master, label, badge, nested, sym)) return undefined
  if (!matchesCollapsedHug(master, label, badge, nested, base)) return undefined
  return { placed, base, badgeBox, sym }
}

function matchesHugFields(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage
) {
  return !(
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
    ])
  )
}

function matchesHugPlacement(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage,
  sym: RuntimeMessage
) {
  return !(
    !translation(raw) ||
    !translation(master) ||
    !isEqual(label.transform, identity) ||
    !translation(badge) ||
    !translation(nested) ||
    !only(sym, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    !isEqual(sym.symbolID, master.guid) ||
    (fieldValue(sym, 'uniformScaleFactor') ?? 1) !== 1 ||
    (fieldValue(raw, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3 ||
    ![undefined, 'RESIZE_TO_FIT'].includes(raw.stackChildCounterSizing as string | undefined)
  )
}

function matchesCollapsedHug(
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage,
  base: Vector
) {
  return !(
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
        fill?.type !== 'SOLID' ||
        fill.visible !== false ||
        !only(fill, ['type', 'visible', 'opacity', 'color', 'blendMode'])
      )
    })
  )
}

function hugLabelOverride(
  sym: RuntimeMessage,
  placed: Vector,
  master: RuntimeMessage,
  label: RuntimeMessage,
  badge: RuntimeMessage
) {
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
    return undefined
  return { text, badgeVisible }
}

type HugLabelBoxes = NonNullable<ReturnType<typeof hugLabelBoxes>>
type HugLabelOverride = NonNullable<ReturnType<typeof hugLabelOverride>>

function hugLabelCache(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  label: RuntimeMessage,
  boxes: HugLabelBoxes,
  override: HugLabelOverride
) {
  const { base } = boxes
  const { text, badgeVisible } = override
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
    !matchesHugWidths(width, runBox.x, baseWidth, base.x)
  )
    return undefined
  return { run, root, badgeText, badgeCache, runBox, spacing }
}

const matchesHugWidths = (
  width: number | undefined,
  placed: number,
  baseWidth: number | undefined,
  base: number
) =>
  width !== undefined &&
  Math.ceil(width) === placed &&
  baseWidth !== undefined &&
  Math.ceil(baseWidth) === base

type HugLabelCache = NonNullable<ReturnType<typeof hugLabelCache>>

function matchesBadgeCache(
  master: RuntimeMessage,
  badge: RuntimeMessage,
  nested: RuntimeMessage,
  boxes: HugLabelBoxes,
  cache: HugLabelCache,
  badgeVisible: boolean,
  radius: number,
  blobs: readonly RuntimeValue[]
) {
  const { base, badgeBox } = boxes
  const { root, badgeText, badgeCache, spacing } = cache
  if (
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
    return undefined
  return badgeCache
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
  const boxes = hugLabelBoxes(raw, master, label, badge, nested)
  if (!boxes) return undefined
  const radius = badgeRadius(badge)
  if (radius === undefined) return undefined
  const override = hugLabelOverride(boxes.sym, boxes.placed, master, label, badge)
  if (!override) return undefined
  const cache = hugLabelCache(raw, master, label, boxes, override)
  if (!cache) return undefined
  const { text, badgeVisible } = override
  const badgeCache = matchesBadgeCache(
    master,
    badge,
    nested,
    boxes,
    cache,
    badgeVisible,
    radius,
    blobs
  )
  if (!badgeCache) return undefined
  const { placed, base } = boxes
  const { runBox } = cache
  if (!badgeVisible) {
    if (placed.y !== base.y || !isEqual(runBox, placed)) return undefined
    return { text, ...placed, length: text.length } as const
  }

  return shownBadgeFlow(badge, nested, boxes, cache, badgeCache, text)
}

function shownBadgeFlow(
  badge: RuntimeMessage,
  nested: RuntimeMessage,
  boxes: HugLabelBoxes,
  cache: HugLabelCache,
  badgeCache: RuntimeMessage,
  text: string
) {
  const { placed, base, badgeBox } = boxes
  const { runBox, run, spacing } = cache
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
    bottom === undefined
  )
    return undefined
  if (
    [left, right, top, bottom, spacing].some((n) => n < 0) ||
    badge.stackSpacing !== 0 ||
    badge.stackPrimaryAlignItems !== 'CENTER' ||
    badge.stackCounterAlignItems !== 'CENTER' ||
    !isEqual(nested.transform, offset(left, top)) ||
    !isEqual(badgeBox, { x: left + nestedBox.x + right, y: top + nestedBox.y + bottom }) ||
    !isEqual(badge.transform, offset(base.x + spacing, 0))
  )
    return undefined
  if (
    runBox.y !== base.y ||
    placed.x !== runBox.x + spacing + badgeBox.x ||
    placed.y !== Math.max(runBox.y, badgeBox.y) ||
    !isEqual(run.transform, offset(0, (placed.y - runBox.y) / 2)) ||
    !isEqual(badgeCache.transform, offset(runBox.x + spacing, (placed.y - badgeBox.y) / 2))
  )
    return undefined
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

type HugLabelProof = NonNullable<ReturnType<typeof provePlainHugLabel>>
type ShownBadge = NonNullable<ReturnType<typeof shownBadgeFlow>>

export function planPlainHugLabel(
  graph: SceneGraph,
  variables: PixsoVariables,
  root: Pair,
  label: Pair,
  badge: Pair,
  nested: Pair,
  rawRoot: RuntimeMessage,
  rawBadge: RuntimeMessage,
  proof: HugLabelProof
) {
  const shown = 'badgeVisible' in proof ? proof : undefined
  if (!matchesHugRootPreview(root, proof) || !matchesHugTextPreview(label, proof, shown))
    return undefined
  if (!matchesBadgePreview(badge, nested, label, shown)) return undefined
  if (!repeatsHugPreview(root, label, badge, nested, shown)) return undefined
  return boundHugLengths(graph, variables, root, badge, rawRoot, rawBadge)
}

function matchesHugRootPreview(root: Pair, proof: HugLabelProof) {
  const r = root.copy
  return !(
    root.source.type !== 'COMPONENT' ||
    r.type !== 'FRAME' ||
    root.source.childIds.length !== 2 ||
    r.childIds.length !== 2 ||
    root.source.primaryAxisSizing !== 'HUG' ||
    root.source.counterAxisSizing !== 'HUG' ||
    !r.visible ||
    r.width !== proof.x ||
    r.height !== proof.y
  )
}

function matchesHugTextPreview(label: Pair, proof: HugLabelProof, shown: ShownBadge | undefined) {
  const labelBox = shown?.labelBox ?? proof
  const text = label.copy
  return !(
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
    !!label.source.styleRuns.length
  )
}

function matchesBadgePreview(
  badge: Pair,
  nested: Pair,
  label: Pair,
  shown: ShownBadge | undefined
) {
  const originalBadge = badge.source
  return !(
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
    )
  )
}

function repeatsHugPreview(
  root: Pair,
  label: Pair,
  badge: Pair,
  nested: Pair,
  shown: ShownBadge | undefined
) {
  return !(
    !except(root.source, root.copy, [
      ...identityFields,
      ...bindingFields,
      'x',
      'y',
      'width',
      'layoutAlignSelf',
      ...(shown ? ['height'] : [])
    ]) ||
    !except(label.source, label.copy, [
      ...identityFields,
      'width',
      'derivedLayout',
      'derivedTextGlyphs',
      'text',
      'autoRename',
      ...(shown ? ['y'] : [])
    ]) ||
    !except(badge.source, badge.copy, [
      ...identityFields,
      ...bindingFields,
      'fillGeometry',
      ...(shown ? ['visible', 'x', 'y', 'derivedLayout'] : [])
    ]) ||
    !except(nested.source, nested.copy, identityFields)
  )
}

function boundHugLengths(
  graph: SceneGraph,
  variables: PixsoVariables,
  root: Pair,
  badge: Pair,
  rawRoot: RuntimeMessage,
  rawBadge: RuntimeMessage
) {
  const originalBadge = badge.source
  const gap = variables.exactLengthAliases(rawRoot, ['itemSpacing'])
  const lengths = variables.exactLengthAliases(rawBadge, [...paddingAndRadii, 'cornerRadius'])
  if (
    !gap ||
    !lengths ||
    !forBoth(graph, root, gap) ||
    root.source.boundVariables.itemSpacing !== gap.itemSpacing ||
    root.source.variableBindingScales.itemSpacing !== 1 ||
    Object.keys(root.copy.boundVariables).length ||
    corners.some((k) => lengths[k] !== lengths.cornerRadius)
  )
    return undefined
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
    return undefined
  return { gap, individual }
}
