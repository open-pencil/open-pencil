import { strToU8, zipSync } from 'fflate'

import type {
  FileFormat,
  SketchFontReference,
  SketchLayer,
  SketchLayerOf,
  SketchOverrideValue,
  SketchShadow,
  SketchSharedStyle,
  SketchStackLayout,
  SketchStyle,
  SketchSwatch,
  SketchTextAttributes
} from '@open-pencil/sketch'

/**
 * Builders for the objects a `.sketch` archive holds, typed by Sketch's published file format so a
 * field Sketch always writes cannot go missing. Defaults are the values Sketch 2025.3 writes when
 * it saves a document (`sketchtool migrate`).
 */

let nextId = 0
const id = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`

export const frame = (x: number, y: number, width: number, height: number): FileFormat.Rect => ({
  _class: 'rect',
  constrainProportions: false,
  x,
  y,
  width,
  height
})

export const color = (red: number, green: number, blue: number, alpha = 1): FileFormat.Color => ({
  _class: 'color',
  red,
  green,
  blue,
  alpha
})

export const context = (
  opacity = 1,
  blendMode: FileFormat.BlendMode = 0
): FileFormat.GraphicsContextSettings => ({ _class: 'graphicsContextSettings', opacity, blendMode })

export const gradient = (
  gradientType: FileFormat.GradientType,
  from: string,
  to: string,
  elipseLength = 0
): FileFormat.Gradient => ({
  _class: 'gradient',
  gradientType,
  from,
  to,
  elipseLength,
  stops: [
    { _class: 'gradientStop', position: 0, color: color(1, 0, 0) },
    { _class: 'gradientStop', position: 1, color: color(0, 0, 1) }
  ]
})

export const fill = (fields: Partial<FileFormat.Fill> = {}): FileFormat.Fill => ({
  _class: 'fill',
  isEnabled: true,
  fillType: 0,
  color: color(1, 0, 0),
  contextSettings: context(),
  gradient: gradient(0, '{0.5, 0}', '{0.5, 1}'),
  noiseIndex: 0,
  noiseIntensity: 0,
  patternFillType: 1,
  patternTileScale: 1,
  ...fields
})

export const shadow = (fields: Partial<SketchShadow> = {}): SketchShadow => ({
  _class: 'shadow',
  isEnabled: true,
  blurRadius: 4,
  color: color(0, 0, 0, 0.5),
  contextSettings: context(),
  offsetX: 0,
  offsetY: 2,
  spread: 0,
  ...fields
})

export const style = (fields: Partial<SketchStyle> = {}): SketchStyle => ({
  _class: 'style',
  do_objectID: id(),
  borderOptions: {
    _class: 'borderOptions',
    isEnabled: true,
    dashPattern: [],
    lineCapStyle: 0,
    lineJoinStyle: 0
  },
  startMarkerType: 0,
  endMarkerType: 0,
  miterLimit: 10,
  windingRule: 1,
  colorControls: {
    _class: 'colorControls',
    isEnabled: false,
    brightness: 0,
    contrast: 1,
    hue: 0,
    saturation: 1
  },
  fills: [],
  borders: [],
  shadows: [],
  innerShadows: [],
  contextSettings: context(),
  ...fields
})

/** A shared text style's attributes, as a layer style's `textStyle` holds them. */
export const textStyle = (
  encodedAttributes: SketchTextAttributes,
  verticalAlignment: FileFormat.TextVerticalAlignment = 0
): FileFormat.TextStyle => ({ _class: 'textStyle', verticalAlignment, encodedAttributes })

/** Smart Layout along `axis` (0 horizontal, 1 vertical), growing from `layoutAnchor`. */
export const smartLayout = (
  axis: FileFormat.InferredLayoutAxis,
  layoutAnchor: FileFormat.InferredLayoutAnchor = 0,
  minSize = 0
): FileFormat.InferredGroupLayout => ({
  _class: 'MSImmutableInferredGroupLayout',
  axis,
  layoutAnchor,
  minSize,
  maxSize: 0
})

/** A 2025 stack laying its layers out in a row from the start, as Sketch saves a new one. */
export const stackLayout = (fields: Partial<SketchStackLayout> = {}): SketchStackLayout => ({
  _class: 'MSImmutableFlexGroupLayout',
  flexDirection: 0,
  justifyContent: 0,
  alignItems: 0,
  allGuttersGap: 0,
  crossAxisGutterGap: 0,
  wrappingEnabled: false,
  alignContent: 0,
  ...fields
})

/** The fields every layer has. */
function common(name: string) {
  return {
    do_objectID: id(),
    booleanOperation: -1,
    exportOptions: {
      _class: 'exportOptions',
      exportFormats: [],
      includedLayerIds: [],
      layerOptions: 0,
      shouldTrim: false
    },
    frame: frame(0, 0, 100, 100),
    isFixedToViewport: false,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    isLocked: false,
    isTemplate: false,
    isVisible: true,
    layerListExpandedType: 0,
    name,
    nameIsFixed: true,
    resizingConstraint: 63,
    resizingType: 0,
    rotation: 0,
    shouldBreakMaskChain: false,
    hasClippingMask: false,
    clippingMaskMode: 0,
    style: style()
  } satisfies Partial<SketchLayer>
}

const rulerData = (): FileFormat.RulerData => ({ _class: 'rulerData', base: 0, guides: [] })

export const point = (
  x: number,
  y: number,
  fields: Partial<FileFormat.CurvePoint> = {}
): FileFormat.CurvePoint => ({
  _class: 'curvePoint',
  cornerRadius: 0,
  cornerStyle: 0,
  curveMode: 1,
  hasCurveFrom: false,
  hasCurveTo: false,
  curveFrom: `{${x}, ${y}}`,
  curveTo: `{${x}, ${y}}`,
  point: `{${x}, ${y}}`,
  ...fields
})

const square = () => [point(0, 0), point(1, 0), point(1, 1), point(0, 1)]

export const shapePath = (
  fields: Partial<SketchLayerOf<'shapePath'>> = {}
): SketchLayerOf<'shapePath'> => ({
  ...common('shapePath'),
  _class: 'shapePath',
  edited: true,
  isClosed: true,
  pointRadiusBehaviour: 1,
  points: square(),
  ...fields
})

export const rectangle = (
  fields: Partial<SketchLayerOf<'rectangle'>> = {}
): SketchLayerOf<'rectangle'> => ({
  ...common('rectangle'),
  _class: 'rectangle',
  edited: false,
  isClosed: true,
  pointRadiusBehaviour: 1,
  points: square(),
  fixedRadius: 0,
  hasConvertedToNewRoundCorners: true,
  needsConvertionToNewRoundCorners: false,
  ...fields
})

export const group = (
  layers: SketchLayer[],
  fields: Partial<SketchLayerOf<'group'>> = {}
): SketchLayerOf<'group'> => ({
  ...common('group'),
  _class: 'group',
  hasClickThrough: false,
  layers,
  ...fields
})

export const shapeGroup = (
  layers: SketchLayer[],
  fields: Partial<SketchLayerOf<'shapeGroup'>> = {}
): SketchLayerOf<'shapeGroup'> => ({
  ...common('shapeGroup'),
  _class: 'shapeGroup',
  hasClickThrough: false,
  windingRule: 1,
  layers,
  ...fields
})

export const artboard = (
  layers: SketchLayer[],
  fields: Partial<SketchLayerOf<'artboard'>> = {}
): SketchLayerOf<'artboard'> => ({
  ...common('artboard'),
  _class: 'artboard',
  hasClickThrough: false,
  horizontalRulerData: rulerData(),
  verticalRulerData: rulerData(),
  backgroundColor: color(1, 1, 1),
  hasBackgroundColor: false,
  includeBackgroundColorInExport: true,
  isFlowHome: false,
  resizesContent: false,
  layers,
  ...fields
})

export const bitmap = (fields: Partial<SketchLayerOf<'bitmap'>> = {}): SketchLayerOf<'bitmap'> => ({
  ...common('bitmap'),
  _class: 'bitmap',
  fillReplacesImage: false,
  image: { _class: 'MSJSONFileReference', _ref_class: 'MSImageData', _ref: 'images/a.png' },
  intendedDPI: 72,
  clippingMask: '{{0, 0}, {1, 0}, {1, 1}, {0, 1}}',
  ...fields
})

/** A run of text over `length` code units from `location`. */
export interface Run {
  location: number
  length: number
  attributes: SketchTextAttributes
}

/** A text layer whose runs are given, or one run over all of it with `attributes`. */
export const text = (
  string: string,
  runs: Run[] | SketchTextAttributes,
  fields: Partial<SketchLayerOf<'text'>> = {}
): SketchLayerOf<'text'> => ({
  ...common('text'),
  _class: 'text',
  textBehaviour: 0,
  automaticallyDrawOnUnderlyingPath: false,
  dontSynchroniseWithSymbol: false,
  lineSpacingBehaviour: 2,
  glyphBounds: '{{0, 0}, {100, 100}}',
  attributedString: {
    _class: 'attributedString',
    string,
    attributes: (Array.isArray(runs)
      ? runs
      : [{ location: 0, length: string.length, attributes: runs }]
    ).map((run) => ({ _class: 'stringAttribute', ...run }))
  },
  ...fields
})

export const font = (
  name: string,
  size: number,
  fields: Partial<SketchTextAttributes> = {}
): SketchTextAttributes => ({
  MSAttributedStringFontAttribute: { _class: 'fontDescriptor', attributes: { name, size } },
  MSAttributedStringColorAttribute: color(0, 0, 0),
  ...fields
})

/** A symbol's source holding `layers`, under the symbol ID its instances name it by. */
export const symbolMaster = (
  symbolID: string,
  layers: SketchLayer[],
  fields: Partial<SketchLayerOf<'symbolMaster'>> = {}
): SketchLayerOf<'symbolMaster'> => ({
  ...common(symbolID),
  _class: 'symbolMaster',
  hasClickThrough: false,
  horizontalRulerData: rulerData(),
  verticalRulerData: rulerData(),
  backgroundColor: color(1, 1, 1),
  hasBackgroundColor: false,
  includeBackgroundColorInExport: true,
  includeBackgroundColorInInstance: false,
  isFlowHome: false,
  resizesContent: false,
  allowsOverrides: true,
  overrideProperties: [],
  symbolID,
  layers,
  ...fields
})

/** An instance of `symbolID` with overrides by `overrideName`. */
export const symbolInstance = (
  symbolID: string,
  overrides: Record<string, SketchOverrideValue> = {},
  fields: Partial<SketchLayerOf<'symbolInstance'>> = {}
): SketchLayerOf<'symbolInstance'> => ({
  ...common('symbolInstance'),
  _class: 'symbolInstance',
  symbolID,
  scale: 1,
  verticalSpacing: 0,
  horizontalSpacing: 0,
  overrideValues: Object.entries(overrides).map(([overrideName, value]) => ({
    _class: 'overrideValue',
    overrideName,
    value
  })),
  ...fields
})

/** A font the document's text names, which it does not embed unless `fields` give its data. */
export const fontReference = (
  fontFamilyName: string,
  postscriptNames: string[],
  fields: Partial<SketchFontReference> = {}
): SketchFontReference => ({
  _class: 'fontReference',
  fontFamilyName,
  fontFileName: `${postscriptNames[0]}.otf`,
  options: 0,
  postscriptNames,
  ...fields
})

export const sharedStyle = (
  do_objectID: string,
  name: string,
  value: SketchStyle
): SketchSharedStyle => ({ _class: 'sharedStyle', do_objectID, name, value })

export const swatch = (
  do_objectID: string,
  name: string,
  value: FileFormat.Color
): SketchSwatch => ({
  _class: 'swatch',
  do_objectID,
  name,
  value
})

export interface ArchiveOptions {
  version?: number
  appVersion?: string
  colorSpace?: number
  fontReferences?: SketchFontReference[]
  files?: Record<string, Uint8Array>
  layerStyles?: SketchSharedStyle[]
  textStyles?: SketchSharedStyle[]
  swatches?: SketchSwatch[]
  /** Symbols copied from libraries, as the document keeps them. */
  librarySymbols?: SketchLayerOf<'symbolMaster'>[]
}

/**
 * A `.sketch` archive holding one page of `layers`, which may be anything, so a test can hand the
 * reader a layer Sketch would never write.
 */
export function rawSketchArchive(layers: unknown[], options: ArchiveOptions = {}): Uint8Array {
  const pageId = id()
  const page = { ...common('Page 1'), _class: 'page', do_objectID: pageId, layers }
  return zipSync({
    'meta.json': strToU8(
      JSON.stringify({ version: options.version ?? 146, appVersion: options.appVersion ?? '101' })
    ),
    'document.json': strToU8(
      JSON.stringify({
        _class: 'document',
        colorSpace: options.colorSpace ?? 1,
        fontReferences: options.fontReferences ?? [],
        layerStyles: { _class: 'sharedStyleContainer', objects: options.layerStyles ?? [] },
        layerTextStyles: { _class: 'sharedTextStyleContainer', objects: options.textStyles ?? [] },
        sharedSwatches: { _class: 'swatchContainer', objects: options.swatches ?? [] },
        foreignSymbols: (options.librarySymbols ?? []).map((symbolMaster) => ({
          _class: 'MSImmutableForeignSymbol',
          symbolMaster
        })),
        pages: [
          { _class: 'MSJSONFileReference', _ref_class: 'MSImmutablePage', _ref: `pages/${pageId}` }
        ]
      })
    ),
    [`pages/${pageId}.json`]: strToU8(JSON.stringify(page)),
    // Sketch keeps each viewer's scroll and zoom here, and refuses an archive without it.
    'user.json': strToU8('{}'),
    ...options.files
  })
}

/** A `.sketch` archive holding one page of `layers`. */
export function sketchArchive(layers: SketchLayer[], options: ArchiveOptions = {}): Uint8Array {
  return rawSketchArchive(layers, options)
}
