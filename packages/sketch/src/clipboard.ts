import { partition } from 'es-toolkit'
import { gunzipSync, strFromU8 } from 'fflate'
import * as v from 'valibot'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import { MAX_UNPACKED_BYTES, SketchFileError, type SketchContents } from './archive'
import { parsePoint } from './geometry'
import type { SketchLayer } from './model'
import { masterSchema, sharedStyleSchema, sketchLayerSchema, swatchSchema } from './schema'

/**
 * The macOS pasteboard type Sketch puts copied layers under: their JSON, gzip-compressed, in the
 * file format Sketch saves (`modelVersion`), with the symbols, styles, and swatches they use.
 */
export const SKETCH_PASTEBOARD_TYPE = 'com.bohemiancoding.sketch.v3'

/** A point as Sketch's pasteboard writes one, `{x, y}` in an `NSValue`. */
const pointSchema = v.looseObject({ value: v.string() })

const pasteboardSchema = v.looseObject({
  modelVersion: v.number(),
  layers: v.array(sketchLayerSchema),
  /** Symbols of the document the layers were copied from, by symbol ID. */
  localSymbols: v.optional(v.record(v.string(), masterSchema), {}),
  /** The document's copies of libraries' symbols, by symbol ID. */
  foreignSymbols: v.optional(
    v.record(v.string(), v.looseObject({ symbolMaster: masterSchema })),
    {}
  ),
  /** Shared layer and text styles the layers use, together. */
  sharedStyles: v.optional(v.array(sharedStyleSchema), []),
  sharedSwatches: v.optional(v.array(swatchSchema), []),
  /** Where the copied layers' box began on the canvas they were copied from. */
  absolutePosition: v.optional(pointSchema)
})

/** The size a gzip stream says it unpacks to, from its last four bytes (RFC 1952). */
function gzipSize(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return view.getUint32(bytes.byteLength - 4, true)
}

/** The pasteboard's JSON, refused before inflating when it says it unpacks past the limit. */
function unpack(bytes: Uint8Array): string {
  // A gzip stream's header and trailer alone take 18 bytes.
  if (bytes.byteLength < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw new SketchFileError('The clipboard holds no layers copied in Sketch.')
  }
  if (gzipSize(bytes) > MAX_UNPACKED_BYTES) {
    throw new SketchFileError('The layers copied in Sketch unpack to more than 1 GB.')
  }
  try {
    return strFromU8(gunzipSync(bytes))
  } catch {
    throw new SketchFileError('Could not read the layers copied in Sketch.')
  }
}

/** `layers` moved together so their box begins at `origin`, as they lay on Sketch's canvas. */
function placed(layers: readonly SketchLayer[], origin: Vector): SketchLayer[] {
  if (layers.length === 0) return []
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  for (const { frame } of layers) {
    minX = Math.min(minX, frame.x)
    minY = Math.min(minY, frame.y)
  }
  const dx = origin.x - minX
  const dy = origin.y - minY
  return layers.map((layer) => ({
    ...layer,
    frame: { ...layer.frame, x: layer.frame.x + dx, y: layer.frame.y + dy }
  }))
}

/**
 * Reads the layers Sketch put on the clipboard (`SKETCH_PASTEBOARD_TYPE`) into what the reader
 * builds layers from: one page of them, where they lay on Sketch's canvas, with the symbols they
 * use off it. The clipboard names no fonts by family and no colour space, so text takes families
 * as `fonts` give them and colours read as sRGB. Throws `SketchFileError` for anything else.
 */
export function readSketchClipboard(bytes: Uint8Array): SketchContents {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), pasteboardSchema), unpack(bytes))
  if (!parsed.success) {
    throw new SketchFileError(
      `Could not read the layers copied in Sketch: ${v.summarize(parsed.issues)}`
    )
  }
  const copied = parsed.output
  const origin = copied.absolutePosition ? parsePoint(copied.absolutePosition.value) : null
  const [textStyles, layerStyles] = partition(
    copied.sharedStyles,
    (style) => style.value.textStyle !== undefined
  )
  return {
    displayP3: false,
    fonts: [],
    pages: [{ name: 'Sketch', layers: origin ? placed(copied.layers, origin) : copied.layers }],
    librarySymbols: [
      ...Object.values(copied.localSymbols),
      ...Object.values(copied.foreignSymbols).map((symbol) => symbol.symbolMaster)
    ],
    layerStyles,
    textStyles,
    swatches: copied.sharedSwatches,
    files: new Map()
  }
}
