import * as v from 'valibot'

import type {
  FileFormat,
  SketchLayer,
  SketchLayerOf,
  SketchSharedStyle,
  SketchStyle,
  SketchSwatch
} from './model'

const rectSchema = v.looseObject({
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number()
})

/** What the reader walks a layer by, before reading it through Sketch's own type for its kind. */
export interface LayerEnvelope {
  _class: string
  do_objectID: string
  frame: v.InferOutput<typeof rectSchema>
  layers?: LayerEnvelope[]
}

/**
 * What the reader walks a layer by: its kind, ID, box, and children. The fields each kind adds are
 * read through Sketch's own types, defaulting where formats leave them out.
 */
export const layerSchema: v.GenericSchema<LayerEnvelope> = v.looseObject({
  _class: v.string(),
  do_objectID: v.string(),
  frame: rectSchema,
  layers: v.optional(v.array(v.lazy(() => layerSchema)))
})

/** A layer, read from here on through Sketch's own type for its kind, as a page's layers are. */
export const sketchLayerSchema: v.GenericSchema<unknown, SketchLayer> = v.custom<SketchLayer>(
  (input) => v.is(layerSchema, input)
)

/** An object of Sketch class `name`, read from here on through Sketch's own type for it. */
export function sketchObject<T>(name: string, check: (input: object) => boolean = () => true) {
  return v.custom<T>(
    (input) =>
      typeof input === 'object' &&
      input !== null &&
      '_class' in input &&
      input._class === name &&
      check(input)
  )
}

export const masterSchema: v.GenericSchema<unknown, SketchLayerOf<'symbolMaster'>> = sketchObject<
  SketchLayerOf<'symbolMaster'>
>('symbolMaster', (input) => v.is(layerSchema, input))

/** What the reader names a shared object by: its ID and name. */
const namedSchema = v.looseObject({ do_objectID: v.string(), name: v.string() })

export const sharedStyleSchema: v.GenericSchema<unknown, SketchSharedStyle> =
  sketchObject<SketchSharedStyle>(
    'sharedStyle',
    (input) =>
      v.is(namedSchema, input) &&
      'value' in input &&
      v.is(sketchObject<SketchStyle>('style'), input.value)
  )

export const swatchSchema: v.GenericSchema<unknown, SketchSwatch> = sketchObject<SketchSwatch>(
  'swatch',
  (input) =>
    v.is(namedSchema, input) &&
    'value' in input &&
    v.is(sketchObject<FileFormat.Color>('color'), input.value)
)
