import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'
import { GeometryCommand as G, KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { blob, color, fieldValue, guid, list, number, record, validPath } from './wire'

type Pair = { raw: RuntimeMessage; source: SceneNode; copy: SceneNode }
const only = (row: RuntimeMessage, keys: readonly string[]) =>
  Object.keys(row).every((k) => keys.includes(k))
const pureTranslation = (value: RuntimeValue | undefined) => {
  const t = record(value)
  return (
    t &&
    number(t.m02) !== undefined &&
    number(t.m12) !== undefined &&
    isEqual(t, { m00: 1, m01: 0, m02: t.m02, m10: 0, m11: 1, m12: t.m12 })
  )
}
const omitted = [
  'guid',
  'parentIndex',
  'phase',
  'type',
  'name',
  'transform',
  'overlayPositionType',
  'sharedSymbolVersion'
] as const
const placement = ['symbolData', 'derivedSymbolData', 'derivedSymbolDataLayoutVersion'] as const
const rootKeys = [
  ...omitted,
  'size',
  'stackMode',
  'stackCounterSizing',
  'stackPrimarySizing',
  'stackSpacing',
  'stackPaddingLeft',
  'stackPaddingRight',
  'stackPaddingTop',
  'stackPaddingBottom',
  'stackCounterAlignItems',
  'autoLayoutItemReverseDraw',
  'stackCounterSpacing',
  'stackWrap',
  'frameMaskDisabled'
] as const
const emptyArrays = [
  'styleOverrideTable',
  'decorations',
  'fallbackFonts',
  'hyperlinkBoxes',
  'placeHolders',
  'glyphPoses'
]
const textKeys = [
  ...emptyArrays,
  'characters',
  'characterStyleIDs',
  'layoutVersion',
  'truncationStartIndex',
  'truncatedHeight',
  'paragraphStyle',
  'layoutSize',
  'fontMetaData',
  'baselines',
  'glyphs'
]
const plainParagraph = {
  listType: 'PLAIN',
  indentationLevel: 0,
  listStartOffset: 0,
  isFirstLineOfList: false,
  sourceDirectionality: 'AUTO',
  directionality: 'AUTO'
}
const plain = (r: RuntimeMessage) =>
  only(r, textKeys) &&
  emptyArrays.every((k) => isEqual(r[k], [])) &&
  r.layoutVersion === 0 &&
  r.truncationStartIndex === -1 &&
  r.truncatedHeight === -1
const point = (r: RuntimeValue | undefined) => {
  const p = record(r)
  return !!p && only(p, ['x', 'y']) && number(p.x) !== undefined && number(p.y) !== undefined
}

function swatchDimensions(raw: RuntimeMessage) {
  const size = record(raw.size),
    w = number(size?.x),
    h = number(size?.y),
    r = number(raw.cornerRadius)
  if (
    !w ||
    !h ||
    !r ||
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    !Number.isInteger(r) ||
    r <= 0 ||
    2 * r >= Math.min(w, h) ||
    fieldValue(raw, 'fillGeometry') !== undefined ||
    fieldValue(raw, 'strokeGeometry') !== undefined ||
    fieldValue(raw, 'vectorData') !== undefined ||
    raw.cornerSmoothing ||
    raw.rectangleCornerRadiiIndependent ||
    ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].some(
      (k) => raw[`rectangle${k}CornerRadius`] !== r
    )
  )
    return undefined
  return { w, h, r }
}

/** A bounded KAPPA outline in original box coordinates, not arbitrary geometry. */
export function parametricSwatch(
  raw: RuntimeMessage,
  geometry: RuntimeValue | undefined,
  blobs: readonly RuntimeValue[]
) {
  const dimensions = swatchDimensions(raw)
  if (!dimensions) return false
  const { w, h, r } = dimensions
  const paths = list(geometry),
    path = record(paths[0]),
    bytes = blob(blobs, path?.blobIndex)
  if (
    paths.length !== 1 ||
    !path ||
    !only(path, ['blobIndex', 'windingRule']) ||
    path.windingRule !== 'NONZERO' ||
    !bytes ||
    !validPath(bytes, true)
  )
    return false
  const d = r * (1 - KAPPA),
    rw = w - r,
    rh = h - r
  const steps: [G, number[]][] = [
    [G.MOVE, [0, r]],
    [G.CUBIC, [0, d, d, 0, r, 0]],
    [G.LINE, [rw, 0]],
    [G.CUBIC, [w - d, 0, w, d, w, r]],
    [G.LINE, [w, rh]],
    [G.CUBIC, [w, h - d, w - d, h, rw, h]],
    [G.LINE, [r, h]],
    [G.CUBIC, [d, h, 0, h - d, 0, rh]],
    [G.LINE, [0, r]],
    [G.CLOSE, []]
  ]
  // Native cubic controls may have been rounded through intermediate Float32 math.
  // Keep the outer boundaries exact and bound error by both one box ULP and radius.
  const ulp = 2 ** (Math.floor(Math.log2(Math.max(w, h))) - 23),
    tolerance = Math.min(ulp, r * 2e-6)
  const contour = { index: 0, ok: true }
  readGeometryBlob(bytes, (op, xy) => {
    const expected = steps.at(contour.index++)
    contour.ok &&=
      !!expected &&
      op === expected[0] &&
      xy.length === expected[1].length &&
      xy.every((v, k) => {
        const p = expected[1][k]
        return p === 0 || p === (k % 2 ? h : w)
          ? v === p
          : Math.abs(v - Math.fround(p)) <= tolerance
      })
  })
  return contour.ok && contour.index === steps.length
}

function directRows(value: RuntimeValue | undefined, pairs: readonly Pair[]) {
  const rows = list(value)
  if (rows.length !== pairs.length) return undefined
  const result = new Map<Pair, RuntimeMessage>()
  for (const entry of rows) {
    const row = record(entry)
    const pair = row && pairs.find((p) => isEqual(row.guidPath, { guids: [p.raw.guid] }))
    if (!row || !pair || result.has(pair)) return undefined
    result.set(pair, row)
  }
  return result
}

function textProof(p: Pair, override: RuntimeMessage, cache: RuntimeMessage) {
  const run = swatchTextRows(p, override, cache)
  if (!run) return false
  return matchesSwatchGlyphRun(p, run.derived, run.text)
}

function swatchTextRows({ raw, source }: Pair, override: RuntimeMessage, cache: RuntimeMessage) {
  const author = record(override.textData),
    derived = record(cache.textData),
    text = author?.characters
  if (
    !only(override, ['guidPath', 'textData']) ||
    !only(cache, ['guidPath', 'textData']) ||
    !author ||
    !derived ||
    typeof text !== 'string' ||
    text === source.text ||
    !/^[\x20-\x7e]+$/.test(text) ||
    text.length > 256 ||
    !plain(author) ||
    !plain(derived) ||
    !plainTextOverride(author, text) ||
    !repeatsSwatchTextBox(derived, raw)
  )
    return undefined
  return { derived, text }
}

function matchesSwatchGlyphRun({ raw, source, copy }: Pair, derived: RuntimeMessage, text: string) {
  const face = record(list(derived.fontMetaData)[0]),
    font = record(raw.fontName),
    key = record(face?.key)
  const baselines = list(derived.baselines),
    line = record(baselines[0]),
    glyphs = list(derived.glyphs)
  return (
    raw.textAutoResize === 'HEIGHT' &&
    raw.stackChildCounterSizing === 'RESIZE_TO_FIT' &&
    source.layoutAlignSelf === 'STRETCH' &&
    baselines.length === 1 &&
    line?.firstCharacter === 0 &&
    line.endCharacter === text.length &&
    point(line.position) &&
    list(derived.fontMetaData).length === 1 &&
    !!font &&
    key?.family === fieldValue(font, 'family') &&
    key?.style === fieldValue(font, 'style') &&
    isEqual(derived.fontMetaData, record(raw.textData)?.fontMetaData) &&
    glyphs.length === text.length &&
    glyphs.every((v, i) => swatchGlyph(v, i, raw.fontSize)) &&
    matchesTextPreview(source, copy, text, glyphs.length)
  )
}

function plainTextOverride(author: RuntimeMessage, text: string) {
  return !(
    !isEqual(
      author.characterStyleIDs,
      Array.from({ length: text.length }, () => 0)
    ) ||
    !isEqual(author.paragraphStyle, [plainParagraph]) ||
    !isEqual(author.layoutSize, { x: 0, y: 0 }) ||
    !['glyphs', 'baselines', 'fontMetaData'].every((k) => isEqual(author[k], []))
  )
}

function repeatsSwatchTextBox(derived: RuntimeMessage, raw: RuntimeMessage) {
  return (
    !Object.hasOwn(derived, 'characters') &&
    isEqual(derived.characterStyleIDs, []) &&
    isEqual(derived.paragraphStyle, []) &&
    isEqual(derived.layoutSize, raw.size)
  )
}

function swatchGlyph(value: RuntimeValue, i: number, fontSize: RuntimeValue | undefined) {
  const g = record(value)
  return (
    !!g &&
    g.firstCharacter === i &&
    g.styleID === 0 &&
    g.fontSize === fontSize &&
    point(g.position) &&
    number(g.blobIndex) !== undefined &&
    number(g.advance) !== undefined
  )
}

function matchesTextPreview(source: SceneNode, copy: SceneNode, text: string, glyphs: number) {
  return (
    !!source.textStyleId &&
    source.textStyleId === copy.textStyleId &&
    !!source.derivedTextGlyphs?.length &&
    copy.derivedTextGlyphs?.length === glyphs &&
    copy.text === text &&
    !source.boundVariables.text &&
    !copy.boundVariables.text &&
    !source.styleRuns.length &&
    !source.textParagraphs.length &&
    !copy.styleRuns.length &&
    !copy.textParagraphs.length &&
    shared(source, copy, ['text', 'autoRename', 'derivedTextGlyphs'])
  )
}

const bookkeeping = new Set(['type', 'id', 'parentId', 'childIds', 'source', 'instanceOverrides'])
const shared = (a: SceneNode, b: SceneNode, except: readonly string[]) =>
  (Object.keys(a) as (keyof SceneNode)[]).every(
    (k) => bookkeeping.has(k) || except.includes(k) || isEqual(a[k], b[k])
  )
const fillPath = 'fills/0/color'
const oneSolid = (v: RuntimeValue | undefined) => {
  const rows = list(v),
    p = record(rows[0])
  return rows.length === 1 && p?.type === 'SOLID' && color(p.color) ? p : undefined
}

type ResolveFillStyle = (
  wire: string
) => { paints: RuntimeValue | undefined; id: string | null } | undefined
type ColorAlias = (value: RuntimeValue) => string | undefined

export function dualLabelSwatch(
  raw: RuntimeMessage,
  base: RuntimeMessage,
  master: SceneNode,
  placed: SceneNode,
  pairs: readonly Pair[],
  blobs: readonly RuntimeValue[],
  issues: ReadonlySet<string>,
  fillStyle: ResolveFillStyle,
  colorAlias: ColorAlias
) {
  const symbol = record(raw.symbolData)
  if (!symbol || !swatchComposition(raw, base, master, placed, pairs, symbol)) return undefined
  // Do not suppress a negative preview diagnostic. In particular a style hint with a conflicting
  // local paint (or a contradictory base paint when no override exists) is not a proven link.
  const losses = [...issues].filter((issue) => issue !== 'text-glyphs-local-proof')
  if (losses.length) return `preview:${losses.sort().join(',')}`
  const spacing = number(raw.stackSpacing)
  if (
    spacing === undefined ||
    spacing < 0 ||
    !repeatsSwatchRoot(raw, base, symbol) ||
    !matchesSwatchRootLayout(raw, master, placed)
  )
    return 'root-layout'
  const flowMismatch = swatchFlowMismatch(pairs, master, spacing)
  if (flowMismatch) return flowMismatch
  const authored = directRows(symbol.symbolOverrides, pairs),
    cache = directRows(raw.derivedSymbolData, pairs)
  if (!authored || !cache) return 'paths'
  for (const p of [pairs[0], pairs[2]]) {
    const o = authored.get(p),
      c = cache.get(p)
    if (!o || !c || !textProof(p, o, c)) return 'authored-text-or-derived-run'
  }
  const p = pairs[1],
    o = authored.get(p),
    c = cache.get(p)
  if (!o || !c) return 'paths'
  if (!matchesSwatchContour(p, c, blobs)) return 'contour-or-swatch-fields'
  return swatchFill(p, o, fillStyle, colorAlias)
}

function swatchComposition(
  raw: RuntimeMessage,
  base: RuntimeMessage,
  master: SceneNode,
  placed: SceneNode,
  pairs: readonly Pair[],
  symbol: RuntimeMessage
) {
  return !(
    base.type !== 'SYMBOL' ||
    raw.type !== 'INSTANCE' ||
    master.type !== 'COMPONENT' ||
    placed.type !== 'FRAME' ||
    !isEqual(symbol.symbolID, base.guid) ||
    raw.stackMode !== 'VERTICAL' ||
    pairs.length !== 3 ||
    !isEqual(
      pairs.map((p) => p.raw.type),
      ['TEXT', 'RECTANGLE', 'TEXT']
    ) ||
    pairs.some(
      (p) =>
        p.raw.type !== p.source.type ||
        p.source.type !== p.copy.type ||
        p.source.childIds.length ||
        p.copy.childIds.length
    )
  )
}

function repeatsSwatchRoot(raw: RuntimeMessage, base: RuntimeMessage, symbol: RuntimeMessage) {
  return !(
    !only(symbol, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    (fieldValue(raw, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3 ||
    !only(raw, [...rootKeys, ...placement]) ||
    !only(base, rootKeys) ||
    !pureTranslation(raw.transform) ||
    !pureTranslation(base.transform) ||
    !isEqual(omit(raw, [...omitted, ...placement]), omit(base, omitted))
  )
}

function matchesSwatchRootLayout(raw: RuntimeMessage, master: SceneNode, placed: SceneNode) {
  return !(
    [
      'stackPaddingLeft',
      'stackPaddingRight',
      'stackPaddingTop',
      'stackPaddingBottom',
      'stackCounterSpacing'
    ].some((k) => raw[k] !== 0) ||
    raw.stackPrimarySizing !== 'RESIZE_TO_FIT' ||
    raw.stackCounterSizing !== 'RESIZE_TO_FIT' ||
    raw.stackWrap !== 'NO_WRAP' ||
    raw.autoLayoutItemReverseDraw !== false ||
    raw.frameMaskDisabled !== true ||
    raw.stackCounterAlignItems !== 'CENTER' ||
    master.layoutMode !== 'VERTICAL' ||
    master.primaryAxisSizing !== 'HUG' ||
    master.counterAxisSizing !== 'HUG' ||
    !shared(master, placed, ['x', 'y'])
  )
}

function swatchFlowMismatch(pairs: readonly Pair[], master: SceneNode, spacing: number) {
  let y = 0
  for (const { raw: child, source, copy } of pairs) {
    if (
      !pureTranslation(child.transform) ||
      !isEqual(child.size, { x: source.width, y: source.height }) ||
      source.width !== master.width ||
      source.x !== 0 ||
      source.y !== y ||
      !isEqual([copy.x, copy.y, copy.width, copy.height], [0, y, source.width, source.height])
    )
      return 'child-layout'
    y += source.height + spacing
  }
  return y - spacing !== master.height ? 'root-size' : undefined
}

function matchesSwatchContour(p: Pair, c: RuntimeMessage, blobs: readonly RuntimeValue[]) {
  return !(
    !only(c, ['guidPath', 'fillGeometry']) ||
    !parametricSwatch(p.raw, c.fillGeometry, blobs) ||
    p.source.fillGeometry.length ||
    p.copy.fillGeometry.length !== 1 ||
    !shared(p.source, p.copy, ['fills', 'fillStyleId', 'fillGeometry', 'boundVariables'])
  )
}

function swatchFill(
  p: Pair,
  o: RuntimeMessage,
  fillStyle: ResolveFillStyle,
  colorAlias: ColorAlias
) {
  if (
    !only(o, ['guidPath', 'fillPaints', 'inheritFillStyleID']) ||
    !oneSolid(p.raw.fillPaints) ||
    p.source.fills.length !== 1 ||
    Object.keys(p.source.boundVariables).length ||
    p.copy.fills.length !== 1
  )
    return 'fill-claim'
  const style = guid(o.inheritFillStyleID)
  if (!style) return 'no-explicit-style-or-token'
  if (isEqual(o.inheritFillStyleID, { sessionID: 0xffffffff, localID: 0xffffffff })) {
    const paint = oneSolid(o.fillPaints)
    const alias = paint?.colorVar && colorAlias(paint.colorVar)
    if (
      !alias ||
      p.copy.fillStyleId !== null ||
      !isEqual(p.copy.boundVariables, { [fillPath]: alias })
    )
      return 'fill-token'
    return { fill: 'token' as const }
  }
  return linkedSwatchFill(p, o, fillStyle(style), colorAlias)
}

function linkedSwatchFill(
  p: Pair,
  o: RuntimeMessage,
  linked: ReturnType<ResolveFillStyle>,
  colorAlias: ColorAlias
) {
  const paint = oneSolid(linked?.paints)
  const alias = paint?.colorVar && colorAlias(paint.colorVar)
  if (
    !linked?.id ||
    !paint ||
    p.copy.fillStyleId !== linked.id ||
    !isEqual(p.copy.boundVariables, alias ? { [fillPath]: alias } : {}) ||
    (fieldValue(o, 'fillPaints') !== undefined && !isEqual(o.fillPaints, linked.paints))
  )
    return 'fill-style'
  return { fill: 'style' as const }
}
