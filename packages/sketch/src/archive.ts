import { unzipSync } from 'fflate'
import * as v from 'valibot'

import type { FileFormat, SketchLayerOf, SketchPage, SketchStyle } from './model'

/** The oldest file format Sketch's published types describe; older files are refused. */
export const OLDEST_FORMAT = 121

const rectSchema = v.looseObject({
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number()
})

interface LayerEnvelope {
  _class: string
  do_objectID: string
  frame: v.InferOutput<typeof rectSchema>
  layers?: LayerEnvelope[]
}

/**
 * What the reader walks a layer by: its kind, ID, box, and children. The fields each kind adds are
 * read through Sketch's own types, defaulting where formats leave them out.
 */
const layerSchema: v.GenericSchema<LayerEnvelope> = v.looseObject({
  _class: v.string(),
  do_objectID: v.string(),
  frame: rectSchema,
  layers: v.optional(v.array(v.lazy(() => layerSchema)))
})

/** An object of Sketch class `name`, read from here on through Sketch's own type for it. */
function sketchObject<T>(name: string, check: (input: object) => boolean = () => true) {
  return v.custom<T>(
    (input) =>
      typeof input === 'object' &&
      input !== null &&
      '_class' in input &&
      input._class === name &&
      check(input)
  )
}

const masterSchema = sketchObject<SketchLayerOf<'symbolMaster'>>('symbolMaster', (input) =>
  v.is(layerSchema, input)
)

const sharedStyleSchema = v.looseObject({
  do_objectID: v.string(),
  name: v.string(),
  value: sketchObject<SketchStyle>('style')
})

const swatchSchema = v.looseObject({
  do_objectID: v.string(),
  name: v.string(),
  value: sketchObject<FileFormat.Color>('color')
})

const metaSchema = v.looseObject({
  version: v.number(),
  appVersion: v.optional(v.string())
})

const fileReferenceSchema = v.looseObject({ _ref: v.string() })

const fontReferenceSchema = v.looseObject({
  fontFamilyName: v.string(),
  postscriptNames: v.optional(v.array(v.string()), []),
  fontData: v.optional(fileReferenceSchema)
})

const containerSchema = <T extends v.GenericSchema>(item: T) =>
  v.optional(v.looseObject({ objects: v.array(item) }), { objects: [] })

const documentSchema = v.looseObject({
  /** 0 unmanaged, 1 sRGB, 2 Display P3. */
  colorSpace: v.optional(v.number(), 0),
  pages: v.array(fileReferenceSchema),
  fontReferences: v.optional(v.array(fontReferenceSchema), []),
  foreignSymbols: v.optional(v.array(v.looseObject({ symbolMaster: masterSchema })), []),
  layerStyles: containerSchema(sharedStyleSchema),
  layerTextStyles: containerSchema(sharedStyleSchema),
  foreignLayerStyles: v.optional(
    v.array(v.looseObject({ localSharedStyle: sharedStyleSchema })),
    []
  ),
  foreignTextStyles: v.optional(
    v.array(v.looseObject({ localSharedStyle: sharedStyleSchema })),
    []
  ),
  sharedSwatches: containerSchema(swatchSchema),
  foreignSwatches: v.optional(v.array(v.looseObject({ localSwatch: swatchSchema })), [])
})

/** A font the document's text names: its family, and its file when the document embeds it. */
export type SketchFontReference = v.InferOutput<typeof fontReferenceSchema>

/** A shared layer or text style, by the ID layers name it with. */
export type SketchSharedStyle = v.InferOutput<typeof sharedStyleSchema>

/** A colour variable, by the ID colours name it with. */
export type SketchSwatch = v.InferOutput<typeof swatchSchema>

export interface SketchArchive {
  meta: v.InferOutput<typeof metaSchema>
  /** Whether the document's colours are Display P3; others are sRGB, as unmanaged ones draw. */
  displayP3: boolean
  fonts: SketchFontReference[]
  pages: SketchPage[]
  /** The document's copies of symbols from libraries, which its instances show. */
  librarySymbols: SketchLayerOf<'symbolMaster'>[]
  /** Shared layer styles, the document's own and its copies of libraries'. */
  layerStyles: SketchSharedStyle[]
  /** Shared text styles, the document's own and its copies of libraries'. */
  textStyles: SketchSharedStyle[]
  /** Colour variables, the document's own and its copies of libraries'. */
  swatches: SketchSwatch[]
  /** The archive's other files by path, such as `images/…` and `fonts/…`. */
  files: ReadonlyMap<string, Uint8Array>
}

export class SketchFileError extends Error {
  override name = 'SketchFileError'
}

function readJSON<T>(
  entries: ReadonlyMap<string, Uint8Array>,
  path: string,
  schema: v.GenericSchema<unknown, T>
): T {
  const bytes = entries.get(path) ?? entries.get(`${path}.json`)
  if (!bytes) throw new SketchFileError(`This .sketch file has no ${path}`)
  const parsed = v.safeParse(
    v.pipe(v.string(), v.parseJson(), schema),
    new TextDecoder().decode(bytes)
  )
  if (!parsed.success) {
    throw new SketchFileError(`Could not read ${path}: ${v.summarize(parsed.issues)}`)
  }
  return parsed.output
}

/**
 * A page validated as a layer, read from here on as Sketch's own type: the fields its layers add to
 * the envelope are trusted to Sketch's types, as Sketch wrote them.
 */
function isPage(envelope: LayerEnvelope): envelope is LayerEnvelope & SketchPage {
  return envelope._class === 'page' && Array.isArray(envelope.layers)
}

function readPage(entries: ReadonlyMap<string, Uint8Array>, path: string): SketchPage {
  const page = readJSON(entries, path, layerSchema)
  if (!isPage(page)) throw new SketchFileError(`${path} is not a page`)
  return page
}

/**
 * The most a document's archive may hold once unpacked. Every page and image is kept in memory, and
 * a browser tab cannot hold much more than this beside the renderer's own copies.
 */
export const MAX_UNPACKED_BYTES = 1024 ** 3

function unzip(bytes: Uint8Array): ReadonlyMap<string, Uint8Array> {
  let unpacked = 0
  try {
    const entries = unzipSync(bytes, {
      // fflate reads both sizes from the archive's directory before it unpacks the entry: it
      // inflates into `originalSize` bytes, and copies a stored entry's `size` bytes as they are.
      filter: ({ size, originalSize }) => {
        unpacked += Math.max(size, originalSize)
        if (unpacked > MAX_UNPACKED_BYTES) {
          throw new SketchFileError(
            'This .sketch file unpacks to more than 1 GB and cannot be opened.'
          )
        }
        return true
      }
    })
    return new Map(Object.entries(entries))
  } catch (error) {
    if (error instanceof SketchFileError) throw error
    throw new SketchFileError(
      'This is not a .sketch file from Sketch 43 or later. Open it in Sketch and save it again.'
    )
  }
}

/** Reads a `.sketch` archive's JSON and files; throws `SketchFileError` for one it cannot read. */
export function readSketchArchive(bytes: Uint8Array): SketchArchive {
  const entries = unzip(bytes)
  const meta = readJSON(entries, 'meta.json', metaSchema)
  if (meta.version < OLDEST_FORMAT) {
    const app = meta.appVersion ? `Sketch ${meta.appVersion}` : 'an old Sketch'
    throw new SketchFileError(
      `This .sketch file was saved by ${app} (file format ${meta.version}). Open it in a current Sketch and save it again.`
    )
  }
  const document = readJSON(entries, 'document.json', documentSchema)
  const pages = document.pages.map((ref) => readPage(entries, ref._ref))
  const files = new Map(
    [...entries].filter(([path]) => !path.endsWith('.json') && !path.endsWith('/'))
  )
  return {
    meta,
    displayP3: document.colorSpace === 2,
    fonts: document.fontReferences,
    pages,
    librarySymbols: document.foreignSymbols.map((symbol) => symbol.symbolMaster),
    layerStyles: [
      ...document.layerStyles.objects,
      ...document.foreignLayerStyles.map((style) => style.localSharedStyle)
    ],
    textStyles: [
      ...document.layerTextStyles.objects,
      ...document.foreignTextStyles.map((style) => style.localSharedStyle)
    ],
    swatches: [
      ...document.sharedSwatches.objects,
      ...document.foreignSwatches.map((swatch) => swatch.localSwatch)
    ],
    files
  }
}
