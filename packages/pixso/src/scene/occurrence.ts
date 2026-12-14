import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { scaleGeometryPaths } from '@open-pencil/scene-graph/copy'

import { layerFields, type PixsoResources } from './fields'
import { CONTAINER_FIELDS, LAYOUT_DISTANCES } from './layout'
import { assignments, bindProperties, componentScope, type PropertyScope } from './properties'
import type { PixsoSharedStyles } from './styles'
import { TEXT_METRICS, textStyleFields } from './text-style'
import type { VariableModes } from './variables'
import { clipsChildren, fieldValue, guid, list, number, record, type PixsoLayer } from './wire'

type Note = (kind: string) => void

const GEOMETRY = new Set([
  ...LAYOUT_DISTANCES,
  'minSize',
  'maxSize',
  'size',
  'transform',
  'fillGeometry',
  'strokeGeometry',
  'strokeWeight',
  'effects',
  'borderTopWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'borderRightWeight',
  'cornerRadius',
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius'
])
const STROKE_STYLE = [
  'strokePaints',
  'dashPattern',
  'strokeAlign',
  'strokeCap',
  'strokeJoin'
] as const
const SWAPPED_STYLE_FIELDS = [
  ...STROKE_STYLE,
  'layoutGrids',
  ...CONTAINER_FIELDS,
  ...LAYOUT_DISTANCES
]
const ASSIGNMENT_FIELDS = new Set(['componentPropAssignment', 'componentPropAssignments'])
const CACHE_METADATA = new Set(['guidPath'])
const OVERRIDE_METADATA = new Set([
  'guidPath',
  'inheritFillStyleID',
  'inheritStrokeStyleID',
  'inheritTextStyleID',
  'isOverrideOverTextStyle'
])
const AUTHORED = new Set([
  ...GEOMETRY,
  ...CONTAINER_FIELDS,
  'stackChildPrimarySizing',
  'stackChildCounterSizing',
  'horizontalConstraint',
  'verticalConstraint',
  'autoLayoutAbsolutePos',
  'name',
  'visible',
  'locked',
  'opacity',
  ...TEXT_METRICS,
  'textTracking',
  'frameMaskDisabled',
  'layoutGrids',
  'mask',
  'maskType',
  'maskIsOutline',
  'borderStrokeWeightsIndependent',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
  'textData',
  'hyperlink',
  'fillPaints',
  ...STROKE_STYLE,
  'overriddenSymbolID',
  'variableModeBySetMap'
])

interface Patch {
  raw: RuntimeMessage
  cached: boolean
  ownerDepth: number
  ownerScale: number
  used: boolean
}

class PathBranch {
  readonly children = new Map<string, PathBranch>()
  readonly patches: Patch[] = []
}

function pathOf(raw: RuntimeMessage): string[] | undefined {
  const path = list(record(raw.guidPath)?.guids).map(guid)
  if (!path.length || path.some((value) => value === undefined)) return undefined
  return path.filter((value): value is string => value !== undefined)
}

function indexPatches(raw: RuntimeMessage, ownerDepth: number, ownerScale: number, note: Note) {
  const tree = new PathBranch(),
    result: Patch[] = []
  function insert(value: RuntimeValue, cached: boolean) {
    const raw = record(value),
      path = raw && pathOf(raw)
    if (!raw || !path) {
      note('instance-invalid-path')
      return
    }
    let branch = tree
    for (const id of path) {
      let child = branch.children.get(id)
      if (!child) {
        child = new PathBranch()
        branch.children.set(id, child)
      }
      branch = child
    }
    const patch = {
      raw: cached ? scalePlacement(raw, ownerScale) : raw,
      cached,
      ownerDepth,
      ownerScale,
      used: false
    }
    branch.patches.push(patch)
    result.push(patch)
  }
  for (const row of list(record(raw.symbolData)?.symbolOverrides)) insert(row, false)
  for (const row of list(raw.derivedSymbolData)) insert(row, true)
  return { tree, patches: result }
}

function mergeAssignments(base: RuntimeMessage, override: RuntimeMessage): RuntimeValue[] {
  const result = new Map<string, RuntimeValue>()
  for (const value of [...assignments(base), ...assignments(override)]) {
    const id = guid(record(value)?.defID)
    if (id) result.set(id, value)
  }
  return [...result.values()]
}

function applyPaintStyle(
  result: RuntimeMessage,
  patch: RuntimeMessage,
  key: 'inheritFillStyleID' | 'inheritStrokeStyleID',
  resources: PixsoResources,
  note: Note
) {
  const id = guid(patch[key])
  const field = key === 'inheritFillStyleID' ? 'fillPaints' : 'strokePaints'
  result[key] = patch[key]
  if (!id || id === '0:0' || id === '4294967295:4294967295' || Object.hasOwn(patch, field)) return
  // Pixso stores both kinds of paint style as FILL resources.
  const paints = resources.fillStylePaints(id)
  if (paints) result[field] = paints
  else
    note(
      field === 'fillPaints' ? 'instance-fill-style-unresolved' : 'instance-stroke-style-unresolved'
    )
}

/** Scale lengths in component space, never the rotation/reflection basis. A derived
 * row is already placed in its owner's space, so only enclosing scales apply. */
function scalePlacement(raw: RuntimeMessage, factor: number) {
  if (factor === 1) return raw
  const size = record(raw.size),
    transform = record(raw.transform)
  const result = { ...raw }
  for (const key of LAYOUT_DISTANCES) {
    const value = number(raw[key])
    if (value !== undefined) result[key] = value * factor
  }
  if (size && typeof size.x === 'number' && typeof size.y === 'number')
    result.size = { x: size.x * factor, y: size.y * factor }
  if (transform && typeof transform.m02 === 'number' && typeof transform.m12 === 'number')
    result.transform = { ...transform, m02: transform.m02 * factor, m12: transform.m12 * factor }
  return result
}

/** The network already follows effective size. Scale borrowed paths to that size,
 * and saved paths only by the scale outside the instance that supplied them. */
function scaleInheritedOutlines(
  source: RuntimeMessage,
  placed: RuntimeMessage,
  fields: Partial<SceneNode>,
  matching: readonly PathBranch[]
) {
  const size = record(source.size)
  const width = number(size?.x) ?? 0,
    height = number(size?.y) ?? 0
  const sx = width > 0 && fields.width ? fields.width / width : 1
  const sy = height > 0 && fields.height ? fields.height / height : 1
  for (const key of ['fillGeometry', 'strokeGeometry'] as const) {
    const paths = fields[key]
    if (!paths?.length) continue
    if (placed[key] === source[key]) {
      if (sx !== 1 || sy !== 1) fields[key] = scaleGeometryPaths(paths, sx, sy)
      continue
    }
    for (const branch of matching) {
      const patch = branch.patches.find((p) => p.cached && p.raw[key] === placed[key])
      if (!patch) continue
      if (patch.ownerScale !== 1)
        fields[key] = scaleGeometryPaths(paths, patch.ownerScale, patch.ownerScale)
      break
    }
  }
}

function applyStyles(
  result: RuntimeMessage,
  patch: RuntimeMessage,
  resources: PixsoResources,
  note: Note
) {
  if (patch.inheritFillStyleID)
    applyPaintStyle(result, patch, 'inheritFillStyleID', resources, note)
  else if (Object.hasOwn(patch, 'fillPaints')) delete result.inheritFillStyleID
  if (patch.inheritStrokeStyleID)
    applyPaintStyle(result, patch, 'inheritStrokeStyleID', resources, note)
  else if (Object.hasOwn(patch, 'strokePaints')) delete result.inheritStrokeStyleID
  if (patch.inheritTextStyleID) {
    result.inheritTextStyleID = patch.inheritTextStyleID
    result.isOverrideOverTextStyle = patch.isOverrideOverTextStyle === true
    Object.assign(result, textStyleFields(patch, resources, note, true))
  } else if (
    result.inheritTextStyleID &&
    (TEXT_METRICS.some((key) => Object.hasOwn(patch, key)) ||
      Object.hasOwn(patch, 'textCase') ||
      Object.hasOwn(patch, 'textDecoration'))
  )
    // Keep the font metadata available without preserving a stale live link.
    result.isOverrideOverTextStyle = true
  if (patch.effects || patch.inheritEffectStyleID) delete result.inheritEffectStyleID
  if (patch.layoutGrids || patch.inheritGridStyleID) delete result.inheritGridStyleID
}

const TEXT_LAYOUT_FIELDS = [
  'size',
  ...TEXT_METRICS,
  'textTracking',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase'
]

// Selecting a style materializes its default case as ORIGINAL. That is also the
// meaning of an omitted case on the same base style; it is not a shaping edit.
const STYLE_REPLAY_FIELDS = new Set([
  'guidPath',
  'inheritTextStyleID',
  'isOverrideOverTextStyle',
  ...TEXT_METRICS,
  'fontVersion',
  'textTracking',
  'textUserLayoutVersion',
  'fontVariations'
])

function hasCleanSingleFaceLayout(source: RuntimeMessage) {
  const data = record(source.textData),
    font = record(source.fontName)
  const faces = list(data?.fontMetaData),
    key = record(record(faces[0])?.key)
  if (
    !data ||
    !data.characters ||
    data.isDirty ||
    !list(data.glyphs).length ||
    !source.size ||
    !isEqual(data.layoutSize, source.size) ||
    faces.length !== 1 ||
    !font?.family ||
    !font.style ||
    key?.family !== font.family ||
    key.style !== font.style ||
    list(data.characterStyleIDs).some((id) => id !== 0) ||
    list(data.fallbackFonts).length
  )
    return false
  return true
}

function repeatsDefaultCase(
  source: RuntimeMessage,
  result: RuntimeMessage,
  patches: readonly Patch[]
) {
  const style = guid(source.inheritTextStyleID)
  if (
    !style ||
    style === '0:0' ||
    style === '4294967295:4294967295' ||
    fieldValue(source, 'textCase') !== undefined ||
    result.textCase !== 'ORIGINAL' ||
    source.isOverrideOverTextStyle ||
    result.isOverrideOverTextStyle !== false ||
    !hasCleanSingleFaceLayout(source)
  )
    return false
  const fontVariations = (row: RuntimeMessage) => fieldValue(row, 'fontVariations') ?? []
  return patches.every(
    ({ cached, raw }) =>
      !cached &&
      guid(raw.inheritTextStyleID) === style &&
      !raw.isOverrideOverTextStyle &&
      (!raw.fontVersion || raw.fontVersion === source.fontVersion) &&
      (fieldValue(raw, 'textUserLayoutVersion') === undefined ||
        raw.textUserLayoutVersion === source.textUserLayoutVersion) &&
      isEqual(fontVariations(raw), fontVariations(source)) &&
      Object.keys(raw).every((key) => STYLE_REPLAY_FIELDS.has(key))
  )
}

function effectiveLayout(
  source: RuntimeMessage,
  result: RuntimeMessage,
  placed: RuntimeMessage | null | undefined,
  patches: readonly Patch[],
  note: Note
) {
  if (placed !== undefined || source.type !== 'TEXT' || result.textData !== source.textData)
    return placed
  const changed = TEXT_LAYOUT_FIELDS.filter((key) => !isEqual(result[key], source[key]))
  if (!changed.length) return undefined
  if (
    changed.length === 1 &&
    changed[0] === 'textCase' &&
    repeatsDefaultCase(source, result, patches)
  ) {
    note('text-glyphs-implicit-original')
    return undefined
  }
  return null
}

function patchRecord(
  source: RuntimeMessage,
  level: readonly PathBranch[],
  resources: PixsoResources,
  note: Note,
  scale = 1
) {
  // An enclosing authored edit wins a nested template's default override.
  const patches = level.flatMap((branch) => branch.patches)
  if (!patches.length) return { raw: scalePlacement(source, scale) }
  patches.sort((a, b) => b.ownerDepth - a.ownerDepth)
  let result = { ...source }
  let textLayout: RuntimeMessage | null | undefined
  for (const cached of [false, true]) {
    if (cached) result = scalePlacement(result, scale)
    const metadata = cached ? CACHE_METADATA : OVERRIDE_METADATA
    for (const patch of patches) {
      if (patch.cached !== cached) continue
      patch.used = true
      const fields = cached ? GEOMETRY : AUTHORED
      let omitted = false
      for (const [key, value] of Object.entries(patch.raw)) {
        if (fields.has(key)) result[key] = value
        else if (cached && key === 'textData') {
          // Geometry may belong to a different string; never merge it into authored text.
          textLayout = record(value) ?? null
        } else if (!cached && ASSIGNMENT_FIELDS.has(key)) {
          result.componentPropAssignment = mergeAssignments(result, patch.raw)
        } else if (!metadata.has(key)) omitted = true
      }
      if (!cached) applyStyles(result, patch.raw, resources, note)
      if (omitted)
        note(cached ? 'instance-cache-fields-not-applied' : 'instance-override-fields-not-applied')
    }
  }
  return { raw: result, textLayout: effectiveLayout(source, result, textLayout, patches, note) }
}

function hasAuthoredField(
  matching: readonly PathBranch[],
  field: string,
  value?: RuntimeValue
): boolean {
  return matching.some(({ patches }) =>
    patches.some(
      ({ raw, cached }) =>
        !cached && Object.hasOwn(raw, field) && (value === undefined || value === raw[field])
    )
  )
}

function selectedComponent(raw: RuntimeMessage) {
  const override = guid(raw.overriddenSymbolID)
  return override && override !== '0:0' ? override : guid(record(raw.symbolData)?.symbolID)
}

function matchingBranches(roots: readonly PathBranch[], id: string): PathBranch[] {
  return roots.flatMap((root) => root.children.get(id) ?? [])
}

interface Expansion {
  roots: readonly PathBranch[]
  properties: PropertyScope
  modes: VariableModes
  ancestors: ReadonlySet<string>
  scale: number
}

export const MAX_EXPANSION_DEPTH = 64

/** Materializes just the effective preview; no template is modified or claimed linked. */
export class PixsoOccurrencePreview {
  private depth = 0

  constructor(
    private readonly graph: SceneGraph,
    private readonly layers: ReadonlyMap<string, PixsoLayer>,
    private readonly children: ReadonlyMap<string, PixsoLayer[]>,
    private readonly resources: PixsoResources,
    private readonly styles: PixsoSharedStyles,
    private readonly typeOf: (layer: PixsoLayer) => NodeType | undefined,
    private budget: number
  ) {}

  expand(ownerId: string, raw: RuntimeMessage, modes: VariableModes, note: Note): number {
    const before = this.budget
    this.expandInstance(
      ownerId,
      raw,
      { properties: new Map(), modes, roots: [], ancestors: new Set(), scale: 1 },
      note
    )
    return before - this.budget
  }

  private expandInstance(parent: string, raw: RuntimeMessage, ambient: Expansion, note: Note) {
    if (this.budget <= 0) {
      note('instance-copy-budget')
      return
    }
    const id = selectedComponent(raw),
      master = id ? this.layers.get(id) : undefined
    if (master?.kind !== 'SYMBOL') {
      note('instance-missing-master')
      return
    }
    if (ambient.ancestors.has(master.id)) {
      note('instance-component-cycle')
      return
    }
    if (this.depth >= MAX_EXPANSION_DEPTH) {
      note('instance-depth-limit')
      return
    }
    const factor = record(raw.symbolData)?.uniformScaleFactor
    let scale = ambient.scale
    if (factor !== undefined) {
      if (typeof factor === 'number' && factor > 0 && Number.isFinite(scale * factor))
        scale *= factor
      else note('instance-invalid-scale')
    }
    const { tree, patches } = indexPatches(raw, ambient.ancestors.size, ambient.scale, note)
    // Some native paths include the selected component root. Its bounds do not
    // replace the placed instance's bounds; only its children are addressed here.
    const roots = [tree, ...ambient.roots]
    const absolute = matchingBranches(roots, master.id)
    const { raw: rootAssignments } = patchRecord(raw, absolute, this.resources, note)
    const rootModes = this.resources.variables.withModes(master.raw, ambient.modes)
    const modes = this.resources.variables.withModes(rootAssignments, rootModes)
    const properties = componentScope(
      master,
      this.layers,
      rootAssignments,
      ambient.properties,
      note,
      (variable) => this.resources.variables.text(variable, modes)
    )
    const ancestors = new Set(ambient.ancestors)
    ancestors.add(master.id)
    this.descend(
      master.id,
      parent,
      { roots: [...roots, ...absolute], properties, modes, ancestors, scale },
      note
    )
    if (patches.some((patch) => !patch.used)) note('instance-unmatched-path')
  }

  private descend(source: string, parent: string, ambient: Expansion, note: Note) {
    if (this.depth >= MAX_EXPANSION_DEPTH) {
      note('instance-depth-limit')
      return
    }
    this.depth++
    try {
      for (const child of this.children.get(source) ?? []) {
        if (this.budget <= 0) {
          note('instance-copy-budget')
          break
        }
        this.addLayer(child, parent, ambient, note)
      }
    } finally {
      this.depth--
    }
  }

  private swappedAppearance(
    source: RuntimeMessage,
    patched: RuntimeMessage,
    matching: readonly PathBranch[]
  ): RuntimeMessage {
    const original = guid(record(source.symbolData)?.symbolID)
    const selected = selectedComponent(patched)
    if (!selected || selected === original) return patched
    const target = this.layers.get(selected)
    if (target?.kind !== 'SYMBOL') return patched
    const result = { ...patched }
    // The placed record can contain a snapshot of the old variant's paint.
    if (patched.fillPaints === source.fillPaints) {
      result.fillPaints = target.raw.fillPaints
      result.inheritFillStyleID = target.raw.inheritFillStyleID
    }
    const before = original ? this.layers.get(original) : undefined
    if (before?.kind !== 'SYMBOL') return result
    for (const field of SWAPPED_STYLE_FIELDS) {
      if (field === 'strokePaints' && patched.strokePaints !== source.strokePaints) continue
      if (!hasAuthoredField(matching, field) && isEqual(source[field], before.raw[field])) {
        result[field] = target.raw[field]
        if (field === 'strokePaints') result.inheritStrokeStyleID = target.raw.inheritStrokeStyleID
        if (field === 'layoutGrids') result.inheritGridStyleID = target.raw.inheritGridStyleID
      }
    }
    // Compare effective clipping: Pixso can omit false on the old master while
    // writing it explicitly on the instance. Placement and size stay untouched.
    if (
      !hasAuthoredField(matching, 'frameMaskDisabled') &&
      clipsChildren(source) === clipsChildren(before.raw)
    )
      result.frameMaskDisabled = !clipsChildren(target.raw)
    return result
  }

  private addLayer(child: PixsoLayer, parent: string, ambient: Expansion, note: Note) {
    const type = this.typeOf(child)
    if (!type) {
      note(`instance-layer:${child.kind}`)
      return
    }
    const matching = matchingBranches(ambient.roots, child.id)
    const bound = bindProperties(child.raw, ambient.properties, note)
    const { raw: patched, textLayout } = patchRecord(
      bound,
      matching,
      this.resources,
      note,
      ambient.scale
    )
    const raw =
      child.kind === 'INSTANCE' ? this.swappedAppearance(child.raw, patched, matching) : patched
    const modes = this.resources.variables.withModes(raw, ambient.modes)
    // A stored paint in a path override may still contain the template's RGB.
    // Resolve only the alias actually supplied on this path, after selecting its mode.
    const fields = layerFields(raw, type, this.resources, note, modes, textLayout, {
      fill: hasAuthoredField(matching, 'fillPaints', raw.fillPaints),
      stroke: hasAuthoredField(matching, 'strokePaints', raw.strokePaints)
    })
    if (type === 'VECTOR') scaleInheritedOutlines(child.raw, raw, fields, matching)
    const node = this.graph.createNode(type, parent, fields)
    this.styles.link(raw, node, note)
    if (this.resources.resolvePaintVariables !== false)
      this.resources.variables.bindPaints(this.graph, node, raw, note)
    this.budget--
    if (child.kind === 'INSTANCE') {
      if (this.children.get(child.id)?.length) {
        note('instance-physical-children')
        this.descend(child.id, node.id, { ...ambient, modes, roots: matching }, note)
      } else {
        // An instance enters a new template namespace. Paths from its parent
        // must explicitly cross this boundary, unlike ordinary groups.
        this.expandInstance(node.id, raw, { ...ambient, modes, roots: matching }, note)
      }
    } else
      this.descend(
        child.id,
        node.id,
        { ...ambient, modes, roots: [...ambient.roots, ...matching] },
        note
      )
  }
}
