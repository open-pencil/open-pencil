import { strToU8, zipSync } from 'fflate'

import { parseSketchFile, type SketchReadOptions } from '@open-pencil/sketch'

type JSONObject = Record<string, unknown>

let nextId = 0
const id = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`

export const frame = (x: number, y: number, width: number, height: number) => ({
  _class: 'rect',
  x,
  y,
  width,
  height
})

export const color = (red: number, green: number, blue: number, alpha = 1) => ({
  _class: 'color',
  red,
  green,
  blue,
  alpha
})

export const context = (opacity = 1, blendMode = 0) => ({
  _class: 'graphicsContextSettings',
  opacity,
  blendMode
})

export const gradient = (gradientType: number, from: string, to: string, elipseLength = 0) => ({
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

export const fill = (fields: JSONObject = {}) => ({
  _class: 'fill',
  isEnabled: true,
  fillType: 0,
  color: color(1, 0, 0),
  contextSettings: context(),
  gradient: gradient(0, '{0.5, 0}', '{0.5, 1}'),
  patternFillType: 1,
  patternTileScale: 1,
  ...fields
})

export const style = (fields: JSONObject = {}) => ({
  _class: 'style',
  windingRule: 1,
  borderOptions: {
    _class: 'borderOptions',
    isEnabled: true,
    dashPattern: [],
    lineCapStyle: 0,
    lineJoinStyle: 0
  },
  fills: [],
  borders: [],
  shadows: [],
  innerShadows: [],
  contextSettings: context(),
  ...fields
})

export function layer(_class: string, fields: JSONObject = {}): JSONObject {
  return {
    _class,
    do_objectID: id(),
    name: _class,
    frame: frame(0, 0, 100, 100),
    booleanOperation: -1,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    isLocked: false,
    isVisible: true,
    nameIsFixed: true,
    rotation: 0,
    shouldBreakMaskChain: false,
    hasClippingMask: false,
    clippingMaskMode: 0,
    style: style(),
    ...fields
  }
}

export const point = (x: number, y: number, fields: JSONObject = {}) => ({
  _class: 'curvePoint',
  cornerRadius: 0,
  curveMode: 1,
  hasCurveFrom: false,
  hasCurveTo: false,
  curveFrom: `{${x}, ${y}}`,
  curveTo: `{${x}, ${y}}`,
  point: `{${x}, ${y}}`,
  ...fields
})

const square = [point(0, 0), point(1, 0), point(1, 1), point(0, 1)]

export const shapePath = (fields: JSONObject = {}) =>
  layer('shapePath', { isClosed: true, edited: true, points: square, ...fields })

export const rectangle = (fields: JSONObject = {}) =>
  layer('rectangle', { isClosed: true, edited: false, fixedRadius: 0, points: square, ...fields })

export const group = (layers: JSONObject[], fields: JSONObject = {}) =>
  layer('group', { layers, ...fields })

interface Run {
  location: number
  length: number
  attributes: JSONObject
}

/** A text layer whose runs are given, or one run over all of it with `attributes`. */
export const text = (string: string, runs: Run[] | JSONObject, fields: JSONObject = {}) =>
  layer('text', {
    textBehaviour: 0,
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

export const font = (name: string, size: number, fields: JSONObject = {}) => ({
  MSAttributedStringFontAttribute: { _class: 'fontDescriptor', attributes: { name, size } },
  MSAttributedStringColorAttribute: color(0, 0, 0),
  ...fields
})

/** A symbol's source holding `layers`, under the symbol ID its instances name it by. */
export const symbolMaster = (symbolID: string, layers: JSONObject[], fields: JSONObject = {}) =>
  layer('symbolMaster', {
    name: symbolID,
    symbolID,
    layers,
    hasBackgroundColor: false,
    includeBackgroundColorInInstance: false,
    backgroundColor: color(1, 1, 1),
    ...fields
  })

/** An instance of `symbolID` with overrides by `overrideName`. */
export const symbolInstance = (
  symbolID: string,
  overrides: Record<string, unknown> = {},
  fields: JSONObject = {}
) =>
  layer('symbolInstance', {
    symbolID,
    scale: 1,
    overrideValues: Object.entries(overrides).map(([overrideName, value]) => ({
      _class: 'overrideValue',
      overrideName,
      value
    })),
    ...fields
  })

export const sharedStyle = (do_objectID: string, name: string, value: JSONObject) => ({
  _class: 'sharedStyle',
  do_objectID,
  name,
  value
})

export const swatch = (do_objectID: string, name: string, value: JSONObject) => ({
  _class: 'swatch',
  do_objectID,
  name,
  value
})

export interface ArchiveOptions {
  version?: number
  appVersion?: string
  colorSpace?: number
  fontReferences?: JSONObject[]
  files?: Record<string, Uint8Array>
  layerStyles?: JSONObject[]
  textStyles?: JSONObject[]
  swatches?: JSONObject[]
  /** Symbols copied from libraries, as the document keeps them. */
  librarySymbols?: JSONObject[]
}

/** A `.sketch` archive holding one page of `layers`. */
export function sketchArchive(layers: JSONObject[], options: ArchiveOptions = {}): Uint8Array {
  const pageId = id()
  const page = layer('page', {
    do_objectID: pageId,
    name: 'Page 1',
    frame: frame(0, 0, 0, 0),
    layers
  })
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
    ...options.files
  })
}

/** Reads one page of `layers` and returns the page's nodes from the top, in order. */
export function readLayers(
  layers: JSONObject[],
  options: ArchiveOptions = {},
  read: SketchReadOptions = {}
) {
  const result = parseSketchFile(sketchArchive(layers, options), read)
  const page = result.graph.getPages()[0]
  return { ...result, page, children: result.graph.getChildren(page.id) }
}
