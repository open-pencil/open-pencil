import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { fieldValue, list, number, record } from './wire'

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
const rootFields = [...ownFields, 'frameMaskDisabled', 'variableConsumptionMap']
const shapeFields = [
  ...rootFields,
  'symbolData',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion'
]
const masterFields = [...rootFields, 'overlayPositionType', 'sharedSymbolVersion']
const emptyArrays = [
  'styleOverrideTable',
  'decorations',
  'fallbackFonts',
  'hyperlinkBoxes',
  'placeHolders',
  'glyphPoses'
]
const textFields = [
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
const only = (row: RuntimeMessage, fields: readonly string[]) =>
  Object.keys(row).every((key) => fields.includes(key))
const box = (value: RuntimeValue | undefined) => {
  const b = record(value),
    x = number(b?.x),
    y = number(b?.y)
  return x && y && x > 0 && y > 0 && isEqual(b, { x, y }) ? { x, y } : undefined
}
const translated = (value: RuntimeValue | undefined) => {
  const t = record(value)
  return (
    t &&
    number(t.m02) !== undefined &&
    number(t.m12) !== undefined &&
    isEqual(t, { ...identity, m02: t.m02, m12: t.m12 })
  )
}
const plain = (row: RuntimeMessage) =>
  only(row, textFields) &&
  emptyArrays.every((key) => isEqual(row[key], [])) &&
  row.layoutVersion === 0 &&
  row.truncationStartIndex === -1 &&
  row.truncatedHeight === -1

function plainGlyphRun(
  layout: RuntimeMessage,
  length: number,
  font: RuntimeMessage,
  source: RuntimeMessage
) {
  const glyphs = list(layout.glyphs),
    lines = list(layout.baselines),
    line = record(lines[0]),
    faces = list(layout.fontMetaData),
    cachedFace = record(record(faces[0])?.key)
  if (
    glyphs.length !== length ||
    lines.length !== 1 ||
    line?.firstCharacter !== 0 ||
    line.endCharacter !== length ||
    !matchesCachedFace(faces, cachedFace, font, source)
  )
    return false
  return glyphs.every((item, i) => matchesPlainGlyph(item, i, source.fontSize))
}

function matchesPlainGlyph(item: RuntimeValue, i: number, fontSize: RuntimeValue | undefined) {
  const g = record(item),
    p = record(g?.position)
  return (
    g?.firstCharacter === i &&
    g.fontSize === fontSize &&
    g.styleID === 0 &&
    number(g.blobIndex) !== undefined &&
    number(p?.x) !== undefined &&
    number(p?.y) !== undefined
  )
}

function matchesCachedFace(
  faces: RuntimeValue[],
  cachedFace: RuntimeMessage | undefined,
  font: RuntimeMessage,
  source: RuntimeMessage
) {
  return (
    faces.length === 1 &&
    typeof font.family === 'string' &&
    typeof font.style === 'string' &&
    cachedFace?.family === font.family &&
    cachedFace.style === font.style &&
    (cachedFace.postscript === '' || cachedFace.postscript === font.postscript) &&
    isEqual(faces, record(source.textData)?.fontMetaData)
  )
}

export function plainCharacterClaim(claim: RuntimeMessage) {
  const text = claim.characters
  return typeof text === 'string' &&
    /^[\x20-\x7e]+$/.test(text) &&
    text.length <= 256 &&
    plain(claim) &&
    isEqual(
      claim.characterStyleIDs,
      Array.from({ length: text.length }, () => 0)
    ) &&
    isEqual(claim.paragraphStyle, [plainParagraph]) &&
    isEqual(claim.layoutSize, { x: 0, y: 0 }) &&
    ['glyphs', 'baselines', 'fontMetaData'].every((k) => isEqual(claim[k], []))
    ? text
    : undefined
}

export function plainLabelRun(layout: RuntimeMessage, text: string, source: RuntimeMessage) {
  const font = record(source.fontName)
  return (
    !!font &&
    plain(layout) &&
    fieldValue(layout, 'characters') === undefined &&
    isEqual(layout.characterStyleIDs, []) &&
    isEqual(layout.paragraphStyle, []) &&
    plainGlyphRun(layout, text.length, font, source)
  )
}

/** Text data only; the caller must independently prove placement ownership. */
export function provePlainTextRun(
  author: RuntimeValue | undefined,
  cached: RuntimeValue | undefined,
  placed: Vector,
  source: RuntimeMessage
) {
  const claim = record(author),
    data = record(cached)
  const text = claim && plainCharacterClaim(claim)
  if (!text || !data || !isEqual(data.layoutSize, placed) || !plainLabelRun(data, text, source))
    return undefined
  return { text, width: placed.x, height: placed.y, glyphs: text.length }
}

function labelPlacement(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  naturalWidth = false
) {
  const placed = box(raw.size),
    base = box(master.size),
    symbol = record(raw.symbolData)
  const font = record(source.fontName)
  const natural =
    naturalWidth && source.textAutoResize === 'WIDTH_AND_HEIGHT' && isEqual(placed, base)
  const rawOpacity = fieldValue(raw, 'opacity')
  const opacity = natural && rawOpacity !== undefined ? number(rawOpacity) : undefined
  if (
    natural &&
    rawOpacity !== undefined &&
    (opacity === undefined ||
      opacity < 0 ||
      opacity > 1 ||
      fieldValue(master, 'opacity') !== undefined)
  )
    return undefined
  if (raw.type !== 'INSTANCE' || master.type !== 'SYMBOL' || source.type !== 'TEXT')
    return undefined
  if (
    !placed ||
    !base ||
    !symbol ||
    !font ||
    !matchesLabelGeometry(raw, master, source, placed, base)
  )
    return undefined
  return { placed, base, symbol, font, natural, opacity }
}

function matchesLabelGeometry(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  placed: Vector,
  base: Vector
) {
  return !(
    placed.y !== base.y ||
    !isEqual(source.size, base) ||
    !translated(raw.transform) ||
    !translated(master.transform) ||
    !isEqual(source.transform, identity)
  )
}

/** A verified string-only edit; derived glyphs are still owned by its own occurrence. */
export function authoredLabel(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  source: RuntimeMessage,
  naturalWidth = false
) {
  const placement = labelPlacement(raw, master, source, naturalWidth)
  if (!placement) return undefined
  const { placed, base, symbol, font, natural, opacity } = placement
  if (!matchesLabelRoot(raw, master, natural, opacity)) return undefined
  if (!allowsLabelResize(source, placed, base) || !matchesLabelSymbol(raw, master, symbol))
    return undefined
  const address = { guids: [source.guid] },
    rootPath = { guids: [master.guid] }
  const text = labelOverride(symbol, address, rootPath, placed, opacity)
  if (!text) return undefined
  const cache = labelCache(raw, address, rootPath, placed, natural)
  if (!cache) return undefined
  const { layout, childBox } = cache
  if (!plainDerivedLabel(layout, childBox) || !plainGlyphRun(layout, text.length, font, source))
    return undefined
  return {
    text,
    width: childBox.x,
    height: childBox.y,
    glyphs: text.length,
    ...(opacity === undefined ? {} : { opacity })
  }
}

function matchesLabelRoot(
  raw: RuntimeMessage,
  master: RuntimeMessage,
  natural: boolean,
  opacity: number | undefined
) {
  return !(
    !only(raw, natural ? [...shapeFields, 'opacity'] : shapeFields) ||
    !only(master, masterFields) ||
    raw.name !== master.name ||
    !isEqual(
      omit(raw, [
        'type',
        'guid',
        'parentIndex',
        'phase',
        'size',
        'transform',
        'symbolData',
        'derivedSymbolData',
        'derivedSymbolDataLayoutVersion',
        ...(opacity === undefined ? [] : ['opacity'])
      ]),
      omit(master, [
        'type',
        'guid',
        'parentIndex',
        'phase',
        'size',
        'transform',
        'overlayPositionType',
        'sharedSymbolVersion'
      ])
    ) ||
    raw.frameMaskDisabled !== true
  )
}

function allowsLabelResize(source: RuntimeMessage, placed: Vector, base: Vector) {
  return !(
    source.horizontalConstraint !== 'SCALE' ||
    source.verticalConstraint !== 'SCALE' ||
    fieldValue(source, 'variableConsumptionMap') !== undefined ||
    fieldValue(source, 'parameterConsumptionMap') !== undefined ||
    (source.textAutoResize !== 'HEIGHT' && source.textAutoResize !== 'WIDTH_AND_HEIGHT') ||
    (placed.x !== base.x && source.textAutoResize !== 'HEIGHT')
  )
}

function matchesLabelSymbol(raw: RuntimeMessage, master: RuntimeMessage, symbol: RuntimeMessage) {
  return !(
    (fieldValue(raw, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3 ||
    !only(symbol, ['symbolID', 'uniformScaleFactor', 'symbolOverrides']) ||
    !isEqual(symbol.symbolID, master.guid) ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1
  )
}

type LabelPath = { guids: (RuntimeValue | undefined)[] }

function labelOverride(
  symbol: RuntimeMessage,
  address: LabelPath,
  rootPath: LabelPath,
  placed: Vector,
  opacity: number | undefined
) {
  const overrides = list(symbol.symbolOverrides),
    [author, root] = overrides.map(record)
  if (
    overrides.length !== 2 ||
    !author ||
    !only(author, ['guidPath', 'textData']) ||
    !isEqual(author.guidPath, address) ||
    !isEqual(root, {
      guidPath: rootPath,
      size: placed,
      ...(opacity === undefined ? {} : { opacity })
    })
  )
    return undefined
  const claim = record(author.textData)
  return claim && plainCharacterClaim(claim)
}

function labelCache(
  raw: RuntimeMessage,
  address: LabelPath,
  rootPath: LabelPath,
  placed: Vector,
  natural: boolean
) {
  const caches = list(raw.derivedSymbolData),
    [cache, rootCache] = caches.map(record),
    layout = record(cache?.textData)
  const cachedSize = cache && fieldValue(cache, 'size')
  const childBox = natural && cachedSize !== undefined ? box(cachedSize) : placed
  if (!matchesNaturalWidth(layout, natural, childBox, placed)) return undefined
  if (
    (caches.length !== 1 && caches.length !== 2) ||
    !cache ||
    !layout ||
    !only(cache, ['guidPath', 'textData', 'size']) ||
    !isEqual(cache.guidPath, address) ||
    !childBox ||
    childBox.y !== placed.y ||
    (cachedSize !== undefined && !isEqual(cachedSize, childBox)) ||
    (caches.length === 2 &&
      !isEqual(rootCache, { guidPath: rootPath }) &&
      !isEqual(rootCache, { guidPath: rootPath, size: placed }))
  )
    return undefined
  return { layout, childBox }
}

function matchesNaturalWidth(
  layout: RuntimeMessage | undefined,
  natural: boolean,
  childBox: Vector | undefined,
  placed: Vector
) {
  const line = record(list(layout?.baselines)[0])
  const width = number(line?.width)
  return !(
    natural &&
    childBox &&
    childBox.x !== placed.x &&
    (width === undefined ||
      width <= 0 ||
      Math.ceil(width) !== childBox.x ||
      record(line?.position)?.x !== 0)
  )
}

function plainDerivedLabel(layout: RuntimeMessage, childBox: Vector) {
  return (
    plain(layout) &&
    fieldValue(layout, 'characters') === undefined &&
    isEqual(layout.characterStyleIDs, []) &&
    isEqual(layout.paragraphStyle, []) &&
    isEqual(layout.layoutSize, childBox)
  )
}

function previewLabelNodes(
  master: SceneNode,
  placed: SceneNode,
  source: SceneNode,
  copy: SceneNode
) {
  return (
    master.type === 'COMPONENT' &&
    placed.type === 'FRAME' &&
    source.type === 'TEXT' &&
    copy.type === 'TEXT' &&
    master.layoutMode === 'NONE' &&
    placed.layoutMode === 'NONE' &&
    source.layoutMode === 'NONE' &&
    copy.layoutMode === 'NONE' &&
    !source.childIds.length &&
    !copy.childIds.length &&
    !source.styleRuns.length &&
    !source.textParagraphs.length &&
    !copy.styleRuns.length &&
    !copy.textParagraphs.length
  )
}

export function matchesLabelPreview(
  master: SceneNode,
  placed: SceneNode,
  source: SceneNode,
  copy: SceneNode,
  proof: NonNullable<ReturnType<typeof authoredLabel>>
) {
  const ignored = new Set(['type', 'id', 'parentId', 'childIds', 'source', 'instanceOverrides'])
  const share = (a: SceneNode, b: SceneNode, except: readonly string[]) =>
    (Object.keys(a) as (keyof SceneNode)[]).every(
      (key) => ignored.has(key) || except.includes(key) || isEqual(a[key], b[key])
    )
  return (
    previewLabelNodes(master, placed, source, copy) &&
    source.derivedTextGlyphs?.length &&
    copy.derivedTextGlyphs?.length === proof.glyphs &&
    copy.text === proof.text &&
    copy.width === proof.width &&
    copy.height === proof.height &&
    !copy.boundVariables.text &&
    !source.boundVariables.text &&
    (proof.opacity === undefined || placed.opacity === proof.opacity) &&
    share(master, placed, [
      'width',
      'x',
      'y',
      ...(proof.opacity === undefined ? [] : ['opacity'])
    ]) &&
    share(source, copy, ['text', 'width', 'autoRename', 'derivedLayout', 'derivedTextGlyphs'])
  )
}
