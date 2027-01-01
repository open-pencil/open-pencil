import {
  BLACK,
  DEFAULT_FONT_FAMILY,
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT
} from './constants'
import { createInstanceOverrideState } from './instances/overrides'
import { NO_LETTER_SPACING } from './text/lengths'
import type { NodeType, SceneNode, SourceMetadata } from './types'

/**
 * The empty list and record that every layer without one shares, frozen so that changing either
 * in place throws instead of changing every layer: a layer's lists and records are replaced,
 * never edited. A layer kept empties of its own before, about 20 objects and 700 bytes each.
 */
const EMPTY_LIST: never[] = []
const EMPTY_RECORD: Record<string, never> = {}
Object.freeze(EMPTY_LIST)
Object.freeze(EMPTY_RECORD)

/** A caller's list, or the shared empty one when it gives none or an empty one. */
function sharedList<T>(given: T[] | undefined): T[] {
  return given && given.length > 0 ? given : EMPTY_LIST
}

/** A caller's record, or the shared empty one when it gives none or an empty one. */
function sharedRecord<V>(given: Record<string, V> | undefined): Record<string, V> {
  return given && Object.keys(given).length > 0 ? given : EMPTY_RECORD
}

/** Whether a list or record is the shared empty one, which is never edited in place. */
export function isSharedEmpty(value: unknown): boolean {
  return value === EMPTY_LIST || value === EMPTY_RECORD
}

/**
 * `source` with its empty lists and records swapped for the shared ones, as a new metadata object
 * when any is swapped, so the caller's is left as it was. The metadata object and its `fig`
 * payload stay the layer's own, since readers write fields of them in place.
 */
function withSharedEmpties(source: SourceMetadata): SourceMetadata {
  const { fig } = source
  const shared = {
    rawNodeFields: sharedRecord(fig.rawNodeFields),
    symbolOverrides: sharedList(fig.symbolOverrides),
    componentPropAssignments: sharedList(fig.componentPropAssignments),
    hiddenSlotAssignments: sharedList(fig.hiddenSlotAssignments),
    derivedSymbolData: sharedList(fig.derivedSymbolData)
  }
  const editedFields = sharedList(source.editedFields)
  const figChanged = (Object.keys(shared) as (keyof typeof shared)[]).some(
    (key) => shared[key] !== fig[key]
  )
  if (!figChanged && editedFields === source.editedFields) return source
  return { ...source, editedFields, fig: figChanged ? { ...fig, ...shared } : fig }
}

/** The name a layer of `type` starts with: its type in words, as Figma names a new layer. */
export function defaultNodeName(type: NodeType): string {
  const words = type.toLowerCase().replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function createDefaultSourceMetadata(): SourceMetadata {
  return {
    format: null,
    id: null,
    orderKey: null,
    editedFields: sharedList<string>(undefined),
    fig: {
      rawSize: null,
      rawTransform: null,
      rawNodeFields: sharedRecord<unknown>(undefined),
      layout: null,
      symbolOverrides: sharedList<unknown>(undefined),
      componentPropAssignments: sharedList<unknown>(undefined),
      hiddenSlotAssignments: sharedList<unknown>(undefined),
      derivedSymbolData: sharedList<unknown>(undefined),
      derivedSymbolDataLayoutVersion: null,
      uniformScaleFactor: null
    }
  }
}

/**
 * Every SceneNode field. Nodes start with all of them, so setting any field later keeps the
 * shape every node shares; a key added after creation turns a JavaScriptCore object into a
 * slower, larger dictionary.
 */
type CompleteNodeFields = SceneNode & Record<keyof SceneNode, unknown>

/** Where Figma aligns a new node's strokes: centered on lines and vectors, outside text, else inside. */
export function defaultStrokeAlign(type: NodeType): SceneNode['strokeAlign'] {
  if (type === 'LINE' || type === 'VECTOR') return 'CENTER'
  return type === 'TEXT' ? 'OUTSIDE' : 'INSIDE'
}

/**
 * Weight and alignment a stroke added to `node` takes: its first stroke's, or what the node keeps
 * with none. Adding a stroke from the panel and from the plugin API both go through here.
 */
export function newStrokeGeometry(
  node: Pick<SceneNode, 'strokes' | 'strokeWeight' | 'strokeAlign'>
): Pick<SceneNode['strokes'][number], 'weight' | 'align'> {
  const first = node.strokes.at(0)
  return { weight: first?.weight ?? node.strokeWeight, align: first?.align ?? node.strokeAlign }
}

/** A new layer's fills: black on text, none elsewhere. */
function defaultFills(type: NodeType): SceneNode['fills'] {
  return type === 'TEXT'
    ? [{ type: 'SOLID', color: BLACK, opacity: 1, visible: true }]
    : sharedList<SceneNode['fills'][number]>(undefined)
}

const LIST_FIELDS = [
  'childIds',
  'strokes',
  'effects',
  'layoutGrids',
  'guides',
  'fillGeometry',
  'strokeGeometry',
  'textDecorationFills',
  'textParagraphs',
  'styleRuns',
  'fontVariations',
  'fontFeatures',
  'dashPattern',
  'connectorControlPoints',
  'gridTemplateColumns',
  'gridTemplateRows',
  'componentPropertyDefinitions',
  'componentPropertyReferences',
  'symbolLinks',
  'variantPropSpecs',
  'exportSettings',
  'interactions',
  'pluginData',
  'pluginRelaunchData',
  'deletedFrom'
] as const satisfies readonly (keyof SceneNode)[]

const RECORD_FIELDS = [
  'componentPropertyAssignments',
  'componentPropertyValues',
  'boundVariables',
  'variableBindingScales',
  'variableAssignmentScales',
  'variableModes'
] as const satisfies readonly (keyof SceneNode)[]

function defaultFields(type: NodeType) {
  return {
    id: '',
    type,
    name: defaultNodeName(type),
    parentId: null,
    childIds: EMPTY_LIST,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    skew: 0,
    transform3d: null,
    transformOrigin: null,
    scene3d: null,
    source: createDefaultSourceMetadata(),
    derivedLayout: null,
    fills: defaultFills(type),
    strokes: EMPTY_LIST,
    effects: EMPTY_LIST,
    layoutGrids: EMPTY_LIST,
    guides: EMPTY_LIST,
    fillStyleId: null,
    strokeStyleId: null,
    textStyleId: null,
    effectStyleId: null,
    gridStyleId: null,
    sharedStyleType: null,
    opacity: 1,
    cornerRadius: 0,
    topLeftRadius: 0,
    topRightRadius: 0,
    bottomRightRadius: 0,
    bottomLeftRadius: 0,
    independentCorners: false,
    cornerSmoothing: 0,
    visible: true,
    locked: false,
    clipsContent: false,
    text: '',
    fontSize: 14,
    fontFamily: DEFAULT_FONT_FAMILY,
    fontWeight: 400,
    italic: false,
    fontStyle: null,
    textAlignHorizontal: 'LEFT',
    textDirection: 'AUTO',
    textLanguage: null,
    leadingTrim: 'NONE',
    lineHeight: null,
    letterSpacing: NO_LETTER_SPACING,
    layoutMode: 'NONE',
    layoutDirection: 'AUTO',
    layoutWrap: 'NO_WRAP',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'MIN',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    itemSpacing: 0,
    counterAxisSpacing: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    blendMode: 'PASS_THROUGH',
    layoutPositioning: 'AUTO',
    layoutGrow: 0,
    layoutAlignSelf: 'AUTO',
    vectorNetwork: null,
    handleMirroring: 'NONE',
    fillGeometry: EMPTY_LIST,
    strokeGeometry: EMPTY_LIST,
    arcData: null,
    textAlignVertical: 'TOP',
    textAutoResize: 'NONE',
    textCase: 'ORIGINAL',
    textDecoration: 'NONE',
    textDecorationStyle: 'SOLID',
    textDecorationThickness: null,
    textDecorationFills: EMPTY_LIST,
    textDecorationSkipInk: true,
    textUnderlineOffset: null,
    maxLines: null,
    textParagraphs: EMPTY_LIST,
    listSpacing: 0,
    paragraphSpacing: 0,
    paragraphIndent: 0,
    hangingList: false,
    styleRuns: EMPTY_LIST,
    fontVariations: EMPTY_LIST,
    opticalSizeFromFontSize: true,
    fontFeatures: EMPTY_LIST,
    horizontalConstraint: 'MIN',
    verticalConstraint: 'MIN',
    strokeCap: 'NONE',
    strokeJoin: 'MITER',
    dashPattern: EMPTY_LIST,
    borderTopWeight: 0,
    borderRightWeight: 0,
    borderBottomWeight: 0,
    borderLeftWeight: 0,
    independentStrokeWeights: false,
    strokeWeight: DEFAULT_STROKE_WEIGHT,
    strokeAlign: defaultStrokeAlign(type),
    strokeMiterLimit: DEFAULT_STROKE_MITER_LIMIT,
    minWidth: null,
    maxWidth: null,
    minHeight: null,
    maxHeight: null,
    targetAspectRatio: null,
    relativeWidth: null,
    relativeHeight: null,
    connectorStart: null,
    connectorEnd: null,
    connectorLineType: 'ELBOWED',
    connectorStartCap: 'ROUND',
    connectorEndCap: 'ARROW_LINES',
    connectorControlPoints: EMPTY_LIST,
    connectorCurveHandles: null,
    connectorLabelPosition: null,
    isMask: false,
    maskType: 'ALPHA',
    maskIsOutline: false,
    gridTemplateColumns: EMPTY_LIST,
    gridTemplateRows: EMPTY_LIST,
    gridColumnGap: 0,
    gridRowGap: 0,
    gridPosition: null,
    gridAutoTracks: 'NONE',
    gridItemsPositioning: 'MANUAL',
    gridChildHorizontalAlign: 'AUTO',
    gridChildVerticalAlign: 'AUTO',
    counterAxisAlignContent: 'AUTO',
    itemReverseZIndex: false,
    strokesIncludedInLayout: false,
    shrinksPastPadding: false,
    expanded: true,
    textTruncation: 'DISABLED',
    autoRename: true,
    pointCount: 5,
    // Figma's: the golden-ratio star, whose inner points line up with its outer ones.
    starInnerRadius: (3 - Math.sqrt(5)) / 2,
    shapeWithTextType: 'SQUARE',
    interactions: EMPTY_LIST,
    slide: null,
    animation: null,
    keyframeTracks: {},
    timeline: null,
    motionPresets: [],
    shapeUserHeight: 0,
    shapeTruncates: false,
    componentId: null,
    instanceOverrides: createInstanceOverrideState(),
    componentPropertyDefinitions: EMPTY_LIST,
    componentPropertyReferences: EMPTY_LIST,
    componentPropertyAssignments: EMPTY_RECORD,
    componentPropertyValues: EMPTY_RECORD,
    componentKey: null,
    sourceLibraryKey: null,
    publishId: null,
    overrideKey: null,
    sharedSymbolVersion: null,
    publishedVersion: null,
    librarySource: null,
    libraryLayerId: null,
    isPublishable: false,
    isSymbolPublishable: false,
    isExposedInstance: false,
    symbolDescription: '',
    symbolLinks: EMPTY_LIST,
    variantPropSpecs: EMPTY_LIST,
    boundVariables: EMPTY_RECORD,
    variableBindingScales: EMPTY_RECORD,
    variableAssignmentScales: EMPTY_RECORD,
    componentScale: 1,
    variableModes: EMPTY_RECORD,
    exportSettings: EMPTY_LIST,
    status: null,
    pluginData: EMPTY_LIST,
    pluginRelaunchData: EMPTY_LIST,
    internalOnly: false,
    deletedFrom: EMPTY_LIST,
    flipX: false,
    flipY: false,
    textPicture: null,
    derivedTextGlyphs: null,
    derivedTextHeight: null,
    textPathData: null,
    textPathBox: null,
    booleanOperation: undefined
  } satisfies CompleteNodeFields
}

type DefaultFields = ReturnType<typeof defaultFields>

const defaultFieldsByType = new Map<NodeType, DefaultFields>()

function sharedDefaultFields(type: NodeType): DefaultFields {
  let fields = defaultFieldsByType.get(type)
  if (!fields) {
    // V8 spreads a copy of the literal about seven times faster than the literal itself.
    fields = { ...defaultFields(type) }
    defaultFieldsByType.set(type, fields)
  }
  return fields
}

export function createDefaultNode(
  generateId: () => string,
  type: NodeType,
  overrides: Partial<SceneNode> = {}
): SceneNode {
  const defaults = sharedDefaultFields(type)
  const node: SceneNode = { ...defaults, id: generateId(), ...overrides }
  for (const field of LIST_FIELDS) {
    Reflect.set(node, field, sharedList<unknown>(overrides[field]))
  }
  for (const field of RECORD_FIELDS) {
    Reflect.set(node, field, sharedRecord<unknown>(overrides[field]))
  }
  node.fills = overrides.fills ? sharedList(overrides.fills) : defaultFills(type)
  node.source = overrides.source
    ? withSharedEmpties(overrides.source)
    : createDefaultSourceMetadata()
  if (node.instanceOverrides === defaults.instanceOverrides) {
    node.instanceOverrides = createInstanceOverrideState()
  }
  if (node.keyframeTracks === defaults.keyframeTracks) {
    node.keyframeTracks = {}
  }
  if (node.motionPresets === defaults.motionPresets) {
    node.motionPresets = []
  }
  return node
}

/** Containers whose bounds follow their children and that set no coordinate space, as in Figma. */
export const FITTED_CONTAINER_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'GROUP',
  'BOOLEAN_OPERATION'
])

/** Layers whose stroke can take a weight per side, as Figma's `strokeTopWeight` and its siblings. */
export const SIDE_STROKE_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'RECTANGLE',
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE'
])

/** The kinds that hold layers of their own on the canvas: what a shadow or a clip encloses. */
export const LAYER_CONTAINER_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'FRAME',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE',
  'SLIDE_ROW',
  'SLIDE_GRID'
])

export function isLayerContainer(node: Pick<SceneNode, 'type'>): boolean {
  return LAYER_CONTAINER_TYPES.has(node.type)
}

/** The kinds that clip their children when their clip content is on. */
export const CLIPPING_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE'
])

/**
 * Whether a layer clips its children: a frame, component, component set or instance with clip
 * content on. A section or group has no such setting in Figma and never clips, whatever an import
 * left in `clipsContent` (Figma desktop, live). Nor does one whose layers share its 3D space,
 * which clipping would flatten.
 */
export function clipsChildren(
  node: Pick<SceneNode, 'type' | 'clipsContent'> & Partial<Pick<SceneNode, 'scene3d'>>
): boolean {
  return node.clipsContent && CLIPPING_TYPES.has(node.type) && !node.scene3d?.preserve3d
}

export const CONTAINER_TYPES = new Set<NodeType>([
  'CANVAS',
  'FRAME',
  'GROUP',
  'BOOLEAN_OPERATION',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE',
  'SLIDE_ROW',
  'SLIDE_GRID'
])
