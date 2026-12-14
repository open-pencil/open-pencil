import { bytesToHex } from '@noble/hashes/utils.js'

import {
  alignGeometryWindingRules,
  resolveVectorNetwork,
  type StyleOverride
} from '@open-pencil/fig/node-change'
import { BLEND_MODES } from '@open-pencil/kiwi/fig'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type {
  CharacterStyleOverride,
  Effect,
  Fill,
  GeometryPath,
  NodeType,
  SceneGraph,
  SceneNode,
  Stroke,
  TextCase
} from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { computeImageHash, imageHeader } from '@open-pencil/scene-graph/images'

import type { PixsoArchive } from '../index'
import { PixsoGlyphs, savedTextBox, type VerifyOutline } from './glyphs'
import { readLayoutGrids, readRulerGuides } from './guides'
import { applyLayout } from './layout'
import { readTextRanges } from './text-ranges'
import { fontFace, numericFeatures } from './text-style'
import { DEFAULT_MODES, PixsoVariables, type VariableModes } from './variables'
import { blob, clipsChildren, color, guid, list, number, record, string, validPath } from './wire'

export type NoteLoss = (kind: string) => void

function matrix(value: RuntimeValue | undefined) {
  const r = record(value)
  const m00 = number(r?.m00),
    m01 = number(r?.m01),
    m02 = number(r?.m02)
  const m10 = number(r?.m10),
    m11 = number(r?.m11),
    m12 = number(r?.m12)
  if (
    m00 === undefined ||
    m01 === undefined ||
    m02 === undefined ||
    m10 === undefined ||
    m11 === undefined ||
    m12 === undefined
  )
    return undefined
  return { m00, m01, m02, m10, m11, m12 }
}

function placement(raw: RuntimeMessage, type: NodeType, note: NoteLoss) {
  const size = record(raw.size)
  const width = Math.max(0, number(size?.x) ?? 0),
    height = Math.max(0, number(size?.y) ?? 0)
  const t = matrix(raw.transform)
  if (!t) {
    if (Object.hasOwn(raw, 'transform')) note('invalid-transform')
    return { width, height }
  }
  const flipX = t.m00 * t.m11 - t.m01 * t.m10 < 0
  const rotation = Math.atan2(t.m10, flipX ? t.m11 : t.m00) * (180 / Math.PI)
  const local = getNodeLocalMatrix({
    type,
    x: 0,
    y: 0,
    width,
    height,
    rotation,
    flipX,
    flipY: false
  })
  if (
    [t.m00 - local[0], t.m01 - local[1], t.m10 - local[3], t.m11 - local[4]].some(
      (value) => Math.abs(value) > 1e-4
    )
  )
    note('affine-scale-or-skew')
  return { width, height, x: t.m02 - local[2], y: t.m12 - local[5], rotation, flipX }
}

export class PixsoResources {
  readonly blobs: readonly RuntimeValue[]
  readonly glyphs: PixsoGlyphs
  readonly defaultStrokeAlign: Stroke['align']
  readonly variables: PixsoVariables
  private readonly images = new Map<string, string | undefined>()
  private readonly styles = new Map<string, RuntimeMessage>()
  constructor(
    private readonly archive: PixsoArchive,
    private readonly graph: SceneGraph,
    readonly resolvePaintVariables: boolean | undefined,
    verifyOutline?: VerifyOutline
  ) {
    // Native v10.04 omits INSIDE, but explicitly writes CENTER and OUTSIDE.
    this.defaultStrokeAlign = archive.version.kiwi_version === 'v10.04' ? 'INSIDE' : 'CENTER'
    this.blobs = list(archive.message.blobs)
    const nodes = list(archive.message.pixsoNodes)
    this.glyphs = new PixsoGlyphs(this.blobs, nodes, verifyOutline)
    this.variables = new PixsoVariables(nodes)
    for (const raw of nodes) {
      const node = record(raw)
      if (!node?.styleType || node.phase === 'REMOVED' || node.phase === 'DELETED') continue
      const id = guid(node.guid)
      if (id) this.styles.set(id, node)
    }
  }

  style(id: string, type: 'FILL' | 'TEXT'): RuntimeMessage | undefined {
    const style = this.styles.get(id)
    return style?.styleType === type ? style : undefined
  }

  fillStylePaints(id: string): RuntimeValue[] | undefined {
    const fills = this.style(id, 'FILL')?.fillPaints
    return Array.isArray(fills) ? fills : undefined
  }

  image(value: RuntimeValue | undefined): string | undefined {
    const image = record(value)
    if (!image) return undefined
    const hash = image.hash instanceof Uint8Array ? bytesToHex(image.hash) : string(image.hash)
    const index = number(image.dataBlob)
    const key = `${hash ?? ''}/${index ?? ''}`
    if (this.images.has(key)) return this.images.get(key)
    const bytes =
      (hash ? this.archive.members.get(`${hash}.png`) : undefined) ?? blob(this.blobs, index)
    const id = bytes && imageHeader(bytes) ? computeImageHash(bytes) : undefined
    if (id && bytes) this.graph.images.set(id, bytes)
    this.images.set(key, id)
    return id
  }
}

function imagePaint(
  p: RuntimeMessage,
  resources: PixsoResources,
  note: NoteLoss
): Partial<Fill> | undefined {
  const imageHash = resources.image(p.image)
  if (!imageHash) {
    note('missing-image')
    return undefined
  }
  const mode = p.imageScaleMode
  return {
    imageHash,
    imageScaleMode: mode === 'FIT' || mode === 'CROP' || mode === 'TILE' ? mode : 'FILL',
    imageTransform: matrix(p.transform),
    imageRotation: number(p.rotation),
    scale: number(p.scale)
  }
}

function resolvedColor(
  raw: RuntimeMessage,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss,
  override = false
) {
  const bound = raw.colorVar
  if (
    bound &&
    (resources.resolvePaintVariables ?? (override && record(bound)?.dataType === 'ALIAS'))
  ) {
    const resolved = color(resources.variables.color(bound, modes))
    if (resolved) return resolved
    note('paint-color-variable-unresolved')
  }
  return color(raw.color)
}

function gradientStops(
  value: RuntimeValue | undefined,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss
) {
  return list(value).flatMap((entry) => {
    const stop = record(entry),
      c = stop && resolvedColor(stop, resources, modes, note),
      position = number(stop?.position)
    if (c && position !== undefined) return [{ color: c, position }]
    note('invalid-gradient-stop')
    return []
  })
}

function paint(
  value: RuntimeValue,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss,
  override = false
): Fill | undefined {
  const p = record(value)
  if (!p) {
    note('invalid-paint')
    return undefined
  }
  const { type } = p
  const opacity = number(p.opacity) ?? 1,
    visible = p.visible !== false
  if (Object.hasOwn(p, 'blendMode') && p.blendMode !== 'NORMAL') note('paint-blend-mode')
  if (type === 'SOLID') {
    const c = resolvedColor(p, resources, modes, note, override)
    // Native exports can carry the effective alpha in both slots. Do not
    // multiply it twice when the two known encodings agree.
    if (c)
      return { type, color: Math.abs(c.a - opacity) < 1e-6 ? { ...c, a: 1 } : c, opacity, visible }
  }
  if (type === 'IMAGE') {
    const fields = imagePaint(p, resources, note)
    if (fields) return { ...fields, type, color: TRANSPARENT, opacity, visible }
    return undefined
  }
  if (
    type === 'GRADIENT_LINEAR' ||
    type === 'GRADIENT_RADIAL' ||
    type === 'GRADIENT_ANGULAR' ||
    type === 'GRADIENT_DIAMOND'
  ) {
    const stops = gradientStops(p.stops, resources, modes, note)
    if (stops.length)
      return {
        type,
        color: TRANSPARENT,
        opacity,
        visible,
        gradientStops: stops,
        gradientTransform: matrix(p.transform)
      }
  }
  note(`paint:${typeof type === 'string' || typeof type === 'number' ? type : 'missing'}`)
  return undefined
}

function paths(
  value: RuntimeValue | undefined,
  resources: PixsoResources,
  note: NoteLoss
): GeometryPath[] {
  return list(value).flatMap((value) => {
    const path = record(value),
      bytes = blob(resources.blobs, path?.blobIndex)
    if (!bytes || !validPath(bytes)) {
      note('unsupported-path-blob')
      return []
    }
    const winding = path?.windingRule
    if (winding !== 'ODD' && winding !== 'NONZERO') {
      note('path-winding-rule')
      return []
    }
    return [{ commandsBlob: bytes, windingRule: winding === 'ODD' ? 'EVENODD' : 'NONZERO' }]
  })
}

function vectorStyles(value: RuntimeValue | undefined, note: NoteLoss): StyleOverride[] {
  const styles: StyleOverride[] = []
  for (const entry of list(value)) {
    const r = record(entry)
    const styleID = number(r?.styleID)
    if (!r || styleID === undefined) {
      note('invalid-vector-style')
      continue
    }
    const style: StyleOverride = { styleID }
    const mirror = r.handleMirroring
    if (mirror === 'NONE' || mirror === 'ANGLE' || mirror === 'ANGLE_AND_LENGTH')
      style.handleMirroring = mirror
    style.strokeCap = string(r.strokeCap)
    style.strokeJoin = string(r.strokeJoin)
    style.cornerRadius = number(r.cornerRadius)
    if (r.styleIdForFill || list(r.fillPaints).length) note('vector-region-paints-not-applied')
    styles.push(style)
  }
  return styles
}

function vector(
  raw: RuntimeMessage,
  resources: PixsoResources,
  note: NoteLoss
): SceneNode['vectorNetwork'] {
  const data = record(raw.vectorData)
  if (!data) return null
  const bytes = blob(resources.blobs, data.vectorNetworkBlob)
  if (!bytes) {
    note('invalid-vector-network')
    return null
  }
  const size = record(raw.size),
    normals = record(data.normalizedSize)
  const network = resolveVectorNetwork(
    {
      size: { x: number(size?.x) ?? 0, y: number(size?.y) ?? 0 },
      vectorData: {
        vectorNetworkBlob: 0,
        normalizedSize: { x: number(normals?.x) ?? 0, y: number(normals?.y) ?? 0 },
        styleOverrideTable: vectorStyles(data.styleOverrideTable, note)
      }
    },
    [bytes]
  )
  if (!network || !validNetwork(network)) {
    note('invalid-vector-network')
    return null
  }
  return network
}

function validNetwork(network: NonNullable<SceneNode['vectorNetwork']>) {
  const { vertices, segments, regions } = network
  return (
    vertices.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)) &&
    segments.every(
      ({ start, end, tangentStart, tangentEnd }) =>
        start < vertices.length &&
        end < vertices.length &&
        [tangentStart.x, tangentStart.y, tangentEnd.x, tangentEnd.y].every(Number.isFinite)
    ) &&
    regions.every(({ loops }) =>
      loops.every((loop) => loop.every((segment) => segment < segments.length))
    )
  )
}

function textLineHeight(raw: RuntimeMessage, note: NoteLoss): SceneNode['lineHeight'] {
  const lineHeight = record(raw.lineHeight),
    value = number(lineHeight?.value)
  if (value === undefined) return null
  const unit = lineHeight?.units
  if (unit === 'PIXELS') return { value, unit }
  // Paired source/native records: Figma auto 100% becomes RAW 1, while
  // a fixed 1.2× line height becomes Pixso PERCENT 1.2, not PERCENT 120.
  if (unit === 'RAW' && value === 1) return null
  if (unit === 'PERCENT') return { value: value * 100, unit }
  note('line-height-unit')
  return null
}

function textSizing(
  raw: RuntimeMessage
): Pick<SceneNode, 'textAlignHorizontal' | 'textAlignVertical' | 'textAutoResize'> {
  const align = raw.textAlignHorizontal,
    vertical = raw.textAlignVertical,
    resize = raw.textAutoResize
  return {
    textAlignHorizontal:
      align === 'CENTER' || align === 'RIGHT' || align === 'JUSTIFIED' ? align : 'LEFT',
    textAlignVertical: vertical === 'CENTER' || vertical === 'BOTTOM' ? vertical : 'TOP',
    textAutoResize: resize === 'HEIGHT' || resize === 'WIDTH_AND_HEIGHT' ? resize : 'NONE'
  }
}

function letterSpacing(raw: RuntimeMessage, note: NoteLoss): SceneNode['letterSpacing'] {
  const length = record(raw.letterSpacing),
    value = number(length?.value)
  if (value !== undefined && length?.units === 'PIXELS') return { value, unit: 'PIXELS' }
  if (value !== undefined && length?.units === 'PERCENT')
    return { value: value * 100, unit: 'PERCENT' }
  if (Object.hasOwn(raw, 'letterSpacing') || number(raw.textTracking)) note('text-tracking-unit')
  return { value: 0, unit: 'PERCENT' }
}

function textCase(value: RuntimeValue | undefined): TextCase | undefined {
  switch (value) {
    case 'ORIGINAL':
    case 'UPPER':
    case 'LOWER':
    case 'TITLE':
    case 'SMALL_CAPS':
    case 'SMALL_CAPS_FORCED':
      return value
    default:
      return undefined
  }
}

function textDecoration(value: RuntimeValue | undefined): SceneNode['textDecoration'] | undefined {
  if (value === 'STRIKETHROUGH' || value === 'UNDERLINE' || value === 'NONE') return value
  return undefined
}

function rangePaints(raw: RuntimeMessage, resources: PixsoResources, note: NoteLoss) {
  if (Array.isArray(raw.fillPaints)) return raw.fillPaints
  const ref = guid(raw.inheritFillStyleID)
  if (!ref || ref === '0:0' || ref === '4294967295:4294967295') return undefined
  const fills = resources.fillStylePaints(ref)
  if (!fills) note('unresolved-text-fill-style')
  return fills
}

function rangeStyle(
  raw: RuntimeMessage,
  data: RuntimeMessage,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss
): CharacterStyleOverride {
  const style: CharacterStyleOverride = {}
  const font = record(raw.fontName)
  if (font && typeof font.family === 'string') {
    const { weight, italic } = fontFace(raw, data, resources)
    Object.assign(style, {
      fontFamily: font.family,
      fontStyle: string(font.style) ?? null,
      fontWeight: weight,
      italic
    })
  }
  const size = number(raw.fontSize)
  if (size !== undefined) style.fontSize = size
  if (Object.hasOwn(raw, 'letterSpacing')) style.letterSpacing = letterSpacing(raw, note)
  if (Object.hasOwn(raw, 'lineHeight')) style.lineHeight = textLineHeight(raw, note)
  const casing = textCase(raw.textCase),
    decoration = textDecoration(raw.textDecoration)
  if (casing) style.textCase = casing
  if (decoration) style.textDecoration = decoration
  const fills = rangePaints(raw, resources, note)
  if (fills) style.fills = fills.flatMap((value) => paint(value, resources, modes, note) ?? [])
  return style
}

function text(
  raw: RuntimeMessage,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss,
  layout: RuntimeMessage | null | undefined
): Partial<SceneNode> {
  const data = record(raw.textData),
    font = record(raw.fontName)
  const fontStyle = string(font?.style)
  const { weight, italic } = fontFace(raw, data, resources)
  const characters = string(data?.characters) ?? ''
  return {
    text: characters,
    derivedLayout: savedTextBox(raw.size, layout, characters),
    derivedTextGlyphs: resources.glyphs.read(layout, characters, note, raw),
    styleRuns: data
      ? readTextRanges(
          raw,
          characters,
          (entry) => rangeStyle(entry, data, resources, modes, note),
          note
        )
      : [],
    textCase: textCase(raw.textCase) ?? 'ORIGINAL',
    textDecoration: textDecoration(raw.textDecoration) ?? 'NONE',
    fontFamily: string(font?.family) ?? 'Inter',
    fontStyle: fontStyle ?? null,
    fontSize: number(raw.fontSize) ?? 14,
    fontWeight: weight,
    italic,
    ...textSizing(raw),
    paragraphIndent: number(raw.paragraphIndent) ?? 0,
    paragraphSpacing: number(raw.paragraphSpacing) ?? 0,
    fontFeatures: numericFeatures(raw, note),
    lineHeight: textLineHeight(raw, note),
    letterSpacing: letterSpacing(raw, note)
  }
}

function effects(
  value: RuntimeValue | undefined,
  resources: PixsoResources,
  modes: VariableModes,
  note: NoteLoss
): Effect[] {
  return list(value).flatMap((entry) => {
    const effect = record(entry),
      type = effect?.type
    if (!effect || (type !== 'DROP_SHADOW' && type !== 'INNER_SHADOW')) {
      note('effect-not-applied')
      return []
    }
    const c = resolvedColor(effect, resources, modes, note),
      radius = number(effect.radius),
      offset = record(effect.offset)
    const x = number(offset?.x),
      y = number(offset?.y)
    const blend = effect.blendMode
    const invalidBlend =
      Object.hasOwn(effect, 'blendMode') &&
      (typeof blend !== 'string' || !Object.hasOwn(BLEND_MODES, blend))
    if (!c || radius === undefined || x === undefined || y === undefined || invalidBlend) {
      note('invalid-shadow')
      return []
    }
    if (Object.hasOwn(effect, 'blendMode') && effect.blendMode !== 'NORMAL')
      note('effect-blend-mode')
    return [
      {
        type,
        color: c,
        offset: { x, y },
        radius,
        spread: number(effect.spread) ?? 0,
        visible: effect.visible !== false,
        showShadowBehindNode: effect.showShadowBehindNode === true
      }
    ]
  })
}

function clipAndBorder(raw: RuntimeMessage): Partial<SceneNode> {
  let maskType: SceneNode['maskType'] = 'ALPHA'
  if (raw.maskType === 'OUTLINE') maskType = 'VECTOR'
  if (raw.maskType === 'LUMINANCE') maskType = 'LUMINANCE'
  return {
    clipsContent: clipsChildren(raw),
    isMask: raw.mask === true,
    maskType,
    maskIsOutline: raw.maskIsOutline === true,
    independentStrokeWeights: raw.borderStrokeWeightsIndependent === true,
    borderTopWeight: number(raw.borderTopWeight) ?? 0,
    borderRightWeight: number(raw.borderRightWeight) ?? 0,
    borderBottomWeight: number(raw.borderBottomWeight) ?? 0,
    borderLeftWeight: number(raw.borderLeftWeight) ?? 0
  }
}

export function layerFields(
  raw: RuntimeMessage,
  type: NodeType,
  resources: PixsoResources,
  note: NoteLoss,
  modes: VariableModes = DEFAULT_MODES,
  textLayout: RuntimeMessage | null | undefined = record(raw.textData),
  overrides?: { fill: boolean; stroke: boolean }
): Partial<SceneNode> {
  const cornerRadius = number(raw.cornerRadius) ?? 0
  const align = string(raw.strokeAlign) ?? resources.defaultStrokeAlign,
    cap = raw.strokeCap,
    join = raw.strokeJoin
  const fills = list(raw.fillPaints).flatMap(
    (value) => paint(value, resources, modes, note, overrides?.fill) ?? []
  )
  const strokes = list(raw.strokePaints).flatMap((value): Stroke[] => {
    const p = paint(value, resources, modes, note, overrides?.stroke)
    if (!p) return []
    return [
      {
        ...p,
        weight: number(raw.strokeWeight) ?? 1,
        align: align === 'INSIDE' || align === 'OUTSIDE' ? align : 'CENTER',
        cap: cap === 'ROUND' || cap === 'SQUARE' ? cap : undefined,
        join: join === 'ROUND' || join === 'BEVEL' || join === 'MITER' ? join : undefined,
        dashPattern: list(raw.dashPattern).flatMap((value) => number(value) ?? [])
      }
    ]
  })
  const operation = raw.booleanOperation
  const network = type === 'VECTOR' ? vector(raw, resources, note) : null
  const fields: Partial<SceneNode> = {
    ...placement(raw, type, note),
    name: string(raw.name) ?? type,
    visible: raw.visible !== false,
    locked: raw.locked === true,
    opacity: number(raw.opacity) ?? 1,
    fills,
    strokes,
    cornerRadius,
    ...clipAndBorder(raw),
    ...(raw.guides ? { guides: readRulerGuides(raw.guides, note) } : {}),
    layoutGrids: readLayoutGrids(raw.layoutGrids, color, note),
    effects: effects(raw.effects, resources, modes, note),
    topLeftRadius: number(raw.rectangleTopLeftCornerRadius) ?? cornerRadius,
    topRightRadius: number(raw.rectangleTopRightCornerRadius) ?? cornerRadius,
    bottomLeftRadius: number(raw.rectangleBottomLeftCornerRadius) ?? cornerRadius,
    bottomRightRadius: number(raw.rectangleBottomRightCornerRadius) ?? cornerRadius,
    independentCorners: raw.rectangleCornerRadiiIndependent === true,
    vectorNetwork: network,
    fillGeometry: alignGeometryWindingRules(paths(raw.fillGeometry, resources, note), network),
    strokeGeometry: paths(raw.strokeGeometry, resources, note)
  }
  if (
    type === 'BOOLEAN_OPERATION' &&
    (operation === 'UNION' ||
      operation === 'SUBTRACT' ||
      operation === 'INTERSECT' ||
      operation === 'EXCLUDE')
  )
    fields.booleanOperation = operation
  if (raw.variableModeBySetMap) fields.variableModes = resources.variables.declaredModes(raw, note)
  applyLayout(raw, fields)
  if (type === 'TEXT') return { ...fields, ...text(raw, resources, modes, note, textLayout) }
  return fields
}
