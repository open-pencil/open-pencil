import { uniq } from 'es-toolkit'
import * as v from 'valibot'

import { isRecord, type UnknownRecord } from '@open-pencil/std/records'

import { LISTING_PARTS } from '../behaviours/kinds'
import { behaviourSchema } from '../behaviours/schema'
import {
  codeComponentSchema,
  codeRenderSchema,
  codeSlotSchema,
  codeSourceSchema
} from '../code-components/schema'
import type { OkHCLPayload } from '../color/okhcl'
import { exportColorProfileSchema } from '../color/schema'
import { commentThreadsSchema } from '../comments/schema'
import { isExportFormatId, type ExportFormatId } from '../export-format'
import { clampExportScale } from '../export-scale'
import { FIG_COMPRESSIONS } from '../fig-compression'
import { iconSchema, iconTintSchema } from '../icons/schema'
import { savedRelativeSizesSchema } from '../layout/schema'
import { enabledLibraryBindingSchema } from '../libraries/schema'
import { lottieSchema } from '../lottie/schema'
import { meshPaintSchema } from '../mesh/schema'
import { shapeTrackDataSchema } from '../motion/schema'
import type { Rect } from '../primitives'
import { shaderPaintSchema } from '../shaders/schema'
import { specBlockSchema } from '../specs/schema'
import { nodeStatusSchema, statusWorkflowSchema } from '../statuses/schema'
import {
  MODE_ATTRIBUTE_PATTERN,
  TOKEN_UNITS,
  type EnabledLibraryBinding,
  type ExportSetting,
  type LayoutDirection,
  type LibraryAssetSource,
  type PluginDataEntry,
  type SourceLibraryPublication,
  type TextDirection,
  type TokenUnit
} from '../types'
import { webPageSchema } from '../web-page/schema'
import {
  jsonPluginDataField,
  textPluginDataField,
  withoutPluginData,
  type PluginDataKey
} from './field'

const DIRECTIONS = ['AUTO', 'LTR', 'RTL'] as const satisfies readonly (
  | TextDirection
  | LayoutDirection
)[]

const textPathBoxSchema: v.GenericSchema<unknown, Rect> = v.pipe(
  v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() }),
  v.check(
    ({ x, y, width, height }) => Number.isFinite(x + y + width + height) && width > 0 && height > 0
  )
)

/** String-valued entries of a JSON object; other entries are dropped, not rejected. */
const boundVariablesSchema = v.pipe(
  v.custom<UnknownRecord>(isRecord),
  v.transform((value) =>
    Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
  )
)

/** Bindings by the style ID of the range that has them; a malformed entry is dropped. */
const textRunBindingsSchema = v.pipe(
  v.record(v.string(), v.unknown()),
  v.transform((value) =>
    Object.fromEntries(
      Object.entries(value).flatMap(([styleID, bound]) => {
        const read = v.safeParse(boundVariablesSchema, bound)
        return /^\d+$/.test(styleID) && read.success ? [[styleID, read.output]] : []
      })
    )
  )
)

/** Every entry must be valid, or the whole value is ignored in favour of native settings. */
const exportSettingsSchema: v.GenericSchema<unknown, ExportSetting[]> = v.array(
  v.pipe(
    v.object({
      scale: v.pipe(v.number(), v.finite()),
      format: v.custom<ExportFormatId>(isExportFormatId),
      suffix: v.optional(v.string()),
      size: v.optional(
        v.object({
          type: v.picklist(['WIDTH', 'HEIGHT']),
          value: v.pipe(v.number(), v.finite())
        })
      ),
      contentsOnly: v.optional(v.boolean()),
      useAbsoluteBounds: v.optional(v.boolean()),
      colorProfile: v.optional(exportColorProfileSchema),
      svgOutlineText: v.optional(v.boolean()),
      svgIdAttribute: v.optional(v.boolean()),
      svgSimplifyStroke: v.optional(v.boolean())
    }),
    // Clamp at the file boundary: imported plugin data may carry a scale the UI never produces.
    v.transform((setting) => ({ ...setting, scale: clampExportScale(setting.scale) }))
  )
)

const librarySourceSchema: v.GenericSchema<unknown, LibraryAssetSource> = v.pipe(
  v.object({
    identity: v.object({ libraryId: v.string(), assetKey: v.string(), revisionId: v.string() }),
    sourceNodeId: v.optional(v.unknown()),
    readOnly: v.optional(v.unknown()),
    contentHash: v.optional(v.unknown())
  }),
  v.transform(({ identity, sourceNodeId, readOnly, contentHash }) => ({
    identity,
    sourceNodeId: typeof sourceNodeId === 'string' ? sourceNodeId : null,
    readOnly: readOnly === true,
    ...(typeof contentHash === 'string' ? { contentHash } : {})
  }))
)

/** Invalid entries are skipped one by one, so one bad binding keeps the others. */
const enabledLibrariesSchema: v.GenericSchema<unknown, EnabledLibraryBinding[]> = v.pipe(
  v.array(v.unknown()),
  v.transform((items) =>
    items.flatMap((item) => {
      const parsed = v.safeParse(enabledLibraryBindingSchema, item)
      return parsed.success ? [parsed.output] : []
    })
  )
)

// Malformed and repeated rule ids are dropped one by one, so one bad entry keeps the others.
const lintIgnoresSchema: v.GenericSchema<unknown, string[]> = v.pipe(
  v.array(v.unknown()),
  v.transform((items) =>
    uniq(
      items.filter(
        (item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 128
      )
    )
  )
)

// Shape only. Whether a string is valid CSS is checked where it is written into a stylesheet.
const cssTextSchema = v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(1000))

/** Token fields Figma has no slot for, with mode ids as the file spells them. */
export interface StoredToken {
  unit?: TokenUnit
  expressions?: Record<string, { css: string; resolved?: number }>
}

const tokenSchema: v.GenericSchema<unknown, StoredToken> = v.object({
  unit: v.optional(v.picklist(TOKEN_UNITS)),
  expressions: v.optional(
    v.record(
      v.string(),
      v.object({ css: cssTextSchema, resolved: v.optional(v.pipe(v.number(), v.finite())) })
    )
  )
})

const okhclSchema: v.GenericSchema<unknown, OkHCLPayload> = v.object({
  version: v.literal(1),
  kind: v.picklist(['fill', 'stroke']),
  index: v.number(),
  color: v.object({
    h: v.number(),
    c: v.number(),
    l: v.number(),
    a: v.fallback(v.optional(v.number()), undefined)
  })
})

const sourceLibraryPublicationSchema: v.GenericSchema<unknown, SourceLibraryPublication> = v.object(
  {
    libraryId: v.string(),
    revisionId: v.string(),
    name: v.string(),
    catalogSource: v.optional(v.string())
  }
)

/**
 * Every plugin-data entry OpenPencil writes under {@link OPEN_PENCIL_PLUGIN_ID}: state Figma's
 * format has no field for. Add a key here, never as a string elsewhere, so reading and writing
 * it share one schema.
 */
export const OPEN_PENCIL_PLUGIN_DATA = {
  /** A text node's direction, on TEXT nodes. */
  textDirection: textPluginDataField('textDirection', 'format', DIRECTIONS),
  /** An auto-layout frame's direction. */
  layoutDirection: textPluginDataField('layoutDirection', 'format', DIRECTIONS),
  /**
   * A layer's relative width and height, with the size each laid out at when saved; Figma keeps
   * the size alone, as fixed.
   */
  relativeSize: jsonPluginDataField('relativeSize', 'format', savedRelativeSizesSchema),
  /** Marks a component set, a spec or a code instance, which Figma would read as a plain frame. */
  nodeType: textPluginDataField('nodeType', 'format', [
    'COMPONENT_SET',
    'SPEC',
    'COMPONENT_RENDER'
  ]),
  /** Variable bindings by field path, including those Figma cannot store natively. */
  boundVariables: jsonPluginDataField('boundVariables', 'format', boundVariablesSchema),
  /**
   * On a TEXT node, the bindings of its ranges Figma cannot store, such as the characters a
   * spec's token shows, by the style ID its record gives each range.
   */
  textRunBindings: jsonPluginDataField('textRunBindings', 'format', textRunBindingsSchema),
  exportSettings: jsonPluginDataField('exportSettings', 'format', exportSettingsSchema),
  /** The node-local rect a TEXT_PATH layout maps onto, which Kiwi has no field for. */
  textPathBox: jsonPluginDataField('textPathBox', 'format', textPathBoxSchema),
  /** The library asset a node was inserted from. */
  librarySource: jsonPluginDataField('librarySource', 'bookkeeping', librarySourceSchema),
  /** The library source layer a library definition's layer copies, on every definition layer. */
  libraryLayer: jsonPluginDataField(
    'libraryLayer',
    'bookkeeping',
    v.pipe(v.string(), v.nonEmpty(), v.maxLength(1024))
  ),
  /**
   * The document root's id, on the DOCUMENT node, whose own GUID is always Figma's `0:0`; the
   * root keeps it across a save as every layer keeps its GUID.
   */
  documentId: jsonPluginDataField(
    'documentId',
    'bookkeeping',
    v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
  ),
  /** Ordered folder and page references on DOCUMENT. Only folders store a name. */
  pageFolders: jsonPluginDataField(
    'pageFolders',
    'bookkeeping',
    v.array(
      v.object({ id: v.string(), parentId: v.nullable(v.string()), name: v.optional(v.string()) })
    )
  ),
  /** Libraries enabled for the document, on the DOCUMENT node. */
  enabledLibraries: jsonPluginDataField('enabledLibraries', 'bookkeeping', enabledLibrariesSchema),
  /**
   * The version the document last published as a library, on the DOCUMENT node, so the file
   * itself is the library: the revision as a catalog stores it but without its images, which the
   * document keeps among its own under the SHA-1 names `images` gives them.
   */
  publishedLibraryRevision: jsonPluginDataField(
    'publishedLibraryRevision',
    'bookkeeping',
    v.object({ revision: v.unknown(), images: v.array(v.tuple([v.string(), v.string()])) })
  ),
  /** The library this document publishes as, on the DOCUMENT node. */
  sourceLibraryPublication: jsonPluginDataField(
    'sourceLibraryPublication',
    'bookkeeping',
    sourceLibraryPublicationSchema
  ),
  /**
   * The layer chosen as the document's thumbnail, on the DOCUMENT node. Figma keeps its own
   * choice outside the file, so a `.fig` carries only this one.
   */
  thumbnail: jsonPluginDataField(
    'thumbnail',
    'bookkeeping',
    v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
  ),
  /** Canvas comment threads, deleted ones included, on the DOCUMENT node. */
  comments: jsonPluginDataField('comments', 'bookkeeping', commentThreadsSchema),
  /** The statuses layers can be in, on the DOCUMENT node. */
  statuses: jsonPluginDataField('statuses', 'bookkeeping', statusWorkflowSchema),
  /** How tightly the document's `.fig` data is compressed, on the DOCUMENT node. */
  figCompression: textPluginDataField('figCompression', 'bookkeeping', FIG_COMPRESSIONS),
  /**
   * The design check rules a layer ignores, by rule id: findings its author keeps on purpose,
   * such as low contrast on a disabled state. It stays in the file, outside library assets.
   */
  lintIgnores: jsonPluginDataField('lintIgnores', 'bookkeeping', lintIgnoresSchema),
  /** A layer's status, any state of the workflow; Figma's `sectionStatusInfo` knows only two. */
  status: jsonPluginDataField('status', 'format', nodeStatusSchema),
  /** Unit and CSS expressions, on each VARIABLE. */
  token: jsonPluginDataField('token', 'format', tokenSchema),
  /** Mode conditions by mode id, on each VARIABLE_SET. */
  modeConditions: jsonPluginDataField(
    'modeConditions',
    'format',
    v.record(v.string(), cssTextSchema)
  ),
  /** The attribute that switches manual modes, on each VARIABLE_SET. */
  modeAttribute: jsonPluginDataField(
    'modeAttribute',
    'format',
    v.pipe(v.string(), v.trim(), v.maxLength(100), v.regex(MODE_ATTRIBUTE_PATTERN))
  ),
  /** The library mode each mode of a copied collection came from, by the file's mode id. */
  libraryModes: jsonPluginDataField('libraryModes', 'format', v.record(v.string(), v.string())),
  /** One entry per paint picked in OkHCL, so the picker reopens on the same coordinates. */
  okhcl: jsonPluginDataField('okhcl', 'content', okhclSchema),
  /** How a main component or component set behaves as a control in preview. */
  behaviour: jsonPluginDataField('behaviour', 'content', behaviourSchema),
  /**
   * What a child of a menu's or a select's listing is other than an item: a group, a label, or a
   * separator, on that layer.
   */
  listingPart: textPluginDataField('listingPart', 'content', LISTING_PARTS),
  /** The icon a frame draws, such as `lucide:home`, on the frame its paths are in. */
  icon: jsonPluginDataField('icon', 'content', iconSchema),
  /** Which of an icon path's paints its icon's color sets, on each path the source drew in it. */
  iconTint: jsonPluginDataField('iconTint', 'content', iconTintSchema),
  /** The Lottie animation a frame was imported from, on that frame. */
  lottie: jsonPluginDataField('lottie', 'content', lottieSchema),
  /** The track of a vector layer's shape, which a `.fig` has no field for, on that layer. */
  shapeTrack: jsonPluginDataField('shapeTrack', 'format', shapeTrackDataSchema),
  /** The web page a frame shows, its address and window, on the frame its layers are in. */
  webPage: jsonPluginDataField('webPage', 'content', webPageSchema),
  /** One entry per paint that draws a shader, matched to its image paint by the frame's hash. */
  shader: jsonPluginDataField('shader', 'content', shaderPaintSchema),
  /** One entry per paint that draws a mesh gradient, matched to its image paint by the frame's hash. */
  mesh: jsonPluginDataField('mesh', 'content', meshPaintSchema),
  /** The component a code instance draws and the props it draws it with, on the instance. */
  codeComponent: jsonPluginDataField('codeComponent', 'content', codeComponentSchema),
  /**
   * The component and props a code instance's sublayers were drawn from, as a hash; one that
   * differs from its component's says the sublayers are out of date.
   */
  codeRender: jsonPluginDataField('codeRender', 'bookkeeping', codeRenderSchema),
  /**
   * The slot of a code instance a layer is content of, on each child of the instance that is a
   * layer of its own rather than one the component rendered.
   */
  codeSlot: jsonPluginDataField('codeSlot', 'content', codeSlotSchema),
  /**
   * Where in its component's source a layer's element is written, on each layer a code instance
   * drew from an element that says.
   */
  codeSource: jsonPluginDataField('codeSource', 'bookkeeping', codeSourceSchema),
  /** The block a spec's sublayer draws, on each sublayer of a spec. */
  specBlock: jsonPluginDataField('specBlock', 'content', specBlockSchema),
  /**
   * Marks a spec as a DESIGN.md: its front matter and the document's variables and text styles
   * are kept in step, each way.
   */
  designSystem: jsonPluginDataField('designSystem', 'content', v.literal(true)),
  /**
   * Marks the layer a `.fig` writes for Figma to stand in for one a Shader effect draws, showing
   * its frame; reading the file back removes it.
   */
  shaderFrame: jsonPluginDataField('shaderFrame', 'format', v.literal(true))
} satisfies Record<string, PluginDataKey>

/** OpenPencil's `content` fields: what a layer is or draws, which only plugin data keeps. */
export const CONTENT_PLUGIN_DATA: readonly PluginDataKey[] = Object.values(
  OPEN_PENCIL_PLUGIN_DATA
).filter((field) => field.role === 'content')

const NOT_CONTENT = Object.values(OPEN_PENCIL_PLUGIN_DATA).filter(
  (field) => field.role !== 'content'
)

/**
 * A node's plugin data that is part of its content, in a stable order: OpenPencil's content
 * fields and every other plugin's entries, which the node carries wherever it goes. Format
 * copies of node fields and bookkeeping are left out. English collation, never code units: library
 * content hashes were published in this order.
 */
export function contentPluginData(entries: readonly PluginDataEntry[]): PluginDataEntry[] {
  return withoutPluginData(entries, NOT_CONTENT).sort(
    (a, b) => a.pluginId.localeCompare(b.pluginId, 'en') || a.key.localeCompare(b.key, 'en')
  )
}
