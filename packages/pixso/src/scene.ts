import { isEqual } from 'es-toolkit'

import { extractExportSettings } from '@open-pencil/fig/node-change'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph, type NodeType, type SceneNode } from '@open-pencil/scene-graph'
import {
  populateInstanceChildren,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'

import { readPixsoArchive, type PixsoArchive } from './index'
import { assignedValues } from './scene/assigned-values'
import { capsule } from './scene/capsule'
import { circleOutline } from './scene/circle'
import { dualLabelSwatch } from './scene/dual-label-swatch'
import { duplicateVectorCache, matchesDuplicateVectorPreview } from './scene/duplicate-vector-cache'
import { layerFields, PixsoResources } from './scene/fields'
import { fixedLeaf, sameFixedLeaf } from './scene/fixed-leaf'
import type { VerifyOutline } from './scene/glyphs'
import { readRulerGuides } from './scene/guides'
import { linkHeadingDivider } from './scene/heading-divider'
import { attachHugLabels } from './scene/hug-label'
import { linearLayout } from './scene/layout'
import { nestedText, propertyPlan, type NestedText } from './scene/nested-text'
import { PixsoOccurrencePreview } from './scene/occurrence'
import { planPlainHugLabel, provePlainHugLabel } from './scene/plain-hug-label'
import { authoredLabel, matchesLabelPreview } from './scene/plain-label'
import { assignments, withoutPropertyPlaceholders } from './scene/properties'
import { matchesRectanglePreview, rectanglePlacement } from './scene/rectangle-cache'
import { stretchChild } from './scene/stretch'
import { PixsoSharedStyles } from './scene/styles'
import { textStyleFields } from './scene/text-style'
import { rootWidthAlias } from './scene/unit-vector'
import { DEFAULT_MODES, type VariableModes } from './scene/variables'
import { compareVectorPaint, vectorPaintClaims } from './scene/vector-local-paint'
import { guid, list, record, string, type PixsoLayer as Layer } from './scene/wire'

const layerTypes: ReadonlyMap<string, NodeType> = new Map([
  ['FRAME', 'FRAME'],
  ['GROUP', 'GROUP'],
  ['SECTION', 'SECTION'],
  ['RECTANGLE', 'RECTANGLE'],
  ['ROUNDED_RECTANGLE', 'ROUNDED_RECTANGLE'],
  ['TEXT', 'TEXT'],
  ['VECTOR', 'VECTOR'],
  ['ELLIPSE', 'ELLIPSE'],
  ['LINE', 'LINE'],
  ['BOOLEAN_OPERATION', 'BOOLEAN_OPERATION'],
  ['SYMBOL', 'COMPONENT'],
  ['INSTANCE', 'INSTANCE']
])
const MAX_INSTANCE_COPIES = 100_000
const MAX_PREVIEW_LAYERS = 500_000

export interface PixsoImportDiagnostic {
  readonly kind: string
  readonly count: number
  readonly examples: readonly string[]
}

/** Closed, opt-in recovery scopes; a failed proof leaves the placed snapshot intact. */
interface PixsoInstanceRecovery {
  readonly hugLabels?: boolean
  readonly slots?: boolean
  readonly plainRectangles?: boolean
  readonly plainLabels?: boolean
  readonly naturalWidthLabels?: boolean
  readonly duplicateVectorCache?: boolean
  readonly unitVectorWidth?: boolean
  readonly vectorPaintOverrides?: boolean
  readonly dualLabelSwatch?: boolean
  readonly plainHugLabels?: boolean
  readonly headingDivider?: boolean
}

/** Internal converter options; the editor does not enable recovery scopes. */
export interface PixsoSceneOptions {
  readonly recovery?: PixsoInstanceRecovery
  readonly verifyOutline?: VerifyOutline
  /** Evaluate all local paint variables (true), or keep snapshots (false).
   * By default only explicit solid paint aliases on instance overrides are evaluated. */
  readonly resolvePaintVariables?: boolean
}

export interface PixsoSceneResult {
  readonly graph: SceneGraph
  /** Original top-level Pixso identity to the graph's independently generated ID. */
  readonly nodeIds: ReadonlyMap<string, string>
  readonly diagnostics: readonly PixsoImportDiagnostic[]
}

type ReportLoss = (kind: string, id: string) => void

function indexLayers(values: readonly RuntimeValue[], note: ReportLoss) {
  const nodes = new Map<string, Layer>()
  const seen = new Set<string>()
  for (const [index, value] of values.entries()) {
    const raw = record(value),
      id = guid(raw?.guid)
    if (!raw || !id) {
      note('invalid-layer-id', String(index))
      continue
    }
    if (seen.has(id)) throw new Error(`Duplicate Pixso layer ${id}`)
    seen.add(id)
    if (raw.phase === 'REMOVED') continue
    const parentIndex = record(raw.parentIndex)
    nodes.set(id, {
      id,
      parent: guid(parentIndex?.guid),
      position: string(parentIndex?.position) ?? '',
      kind: string(raw.type) ?? 'unknown',
      raw: withoutPropertyPlaceholders(raw, (issue) => note(issue, id))
    })
  }
  return nodes
}

function siblingOrder(a: Layer, b: Layer) {
  if (a.position === b.position) return 0
  return a.position < b.position ? -1 : 1
}

function indexChildren(nodes: ReadonlyMap<string, Layer>) {
  const children = new Map<string, Layer[]>()
  const pages: Layer[] = []
  for (const layer of nodes.values()) {
    if (layer.kind === 'CANVAS') {
      if (!layer.parent || layer.parent === '0:0' || nodes.get(layer.parent)?.kind === 'DOCUMENT')
        pages.push(layer)
    } else if (layer.parent && nodes.has(layer.parent)) {
      const siblings = children.get(layer.parent) ?? []
      siblings.push(layer)
      children.set(layer.parent, siblings)
    }
  }
  for (const siblings of children.values()) siblings.sort(siblingOrder)
  return { children, pages: pages.sort(siblingOrder) }
}

function singleAddress(row: RuntimeMessage | undefined) {
  const path = list(record(row?.guidPath)?.guids)
  return path.length === 1 ? guid(path[0]) : undefined
}

// A saved path can be just an address or repeat the exact geometry of a direct
// child. Never treat an authored claim, an unknown field or a foreign path as inert.
function repeatsChild(
  row: RuntimeValue,
  master: string | undefined,
  layers: ReadonlyMap<string, Layer>
) {
  const cache = record(row)
  const id = singleAddress(cache)
  if (!cache || !master || !id) return false
  const child = layers.get(id)
  if (child?.parent !== master) return false
  return Object.entries(cache).every(
    ([key, value]) =>
      key === 'guidPath' ||
      ((key === 'size' ||
        key === 'transform' ||
        key === 'fillGeometry' ||
        key === 'strokeGeometry') &&
        isEqual(value, child.raw[key]))
  )
}

function hasOverrides(raw: RuntimeMessage, acceptsCache?: (row: RuntimeValue) => boolean) {
  const symbol = record(raw.symbolData)
  return (
    (symbol?.uniformScaleFactor ?? 1) !== 1 ||
    (!acceptsCache && list(symbol?.symbolOverrides).length > 0) ||
    list(raw.componentPropAssignments).length > 0 ||
    list(raw.componentPropAssignment).length > 0 ||
    list(raw.componentPropRef).length > 0 ||
    Object.hasOwn(raw, 'overriddenSymbolID') ||
    list(raw.derivedSymbolData).some((row) => !acceptsCache?.(row))
  )
}

function isVariable({ kind }: Layer) {
  return kind === 'VARIABLE' || kind === 'VARIABLE_SET'
}

function hasLayout(raw: RuntimeMessage) {
  return Object.hasOwn(raw, 'stackMode') && raw.stackMode !== 'NONE'
}

function noteSemantics({ raw, id }: Layer, note: ReportLoss) {
  if (hasLayout(raw) && !linearLayout(raw.stackMode)) note('auto-layout', id)
  if (list(raw.prototypeInteractions).length) note('prototype-interactions', id)
  if (list(raw.componentPropDef).length || list(raw.componentPropRef).length)
    note('component-properties', id)
}

/** A layer snapshot can still point at an earlier variable after its linked style
 * changes. Same-binding snapshots can differ by mode and must stay local. */
function applyBasePaintStyles(layer: Layer, resources: PixsoResources) {
  for (const key of ['fillPaints', 'strokePaints'] as const) {
    const raw = layer.raw
    const ref = guid(key === 'fillPaints' ? raw.inheritFillStyleID : raw.inheritStrokeStyleID)
    if (!ref || ref === '0:0' || ref === '4294967295:4294967295') continue
    const placed = list(raw[key]),
      linked = resources.fillStylePaints(ref)
    if (placed.length !== 1 || linked?.length !== 1) continue
    const paint = record(placed[0]),
      style = record(linked[0])
    if (paint?.type !== 'SOLID' || style?.type !== 'SOLID' || !record(style.color)) continue
    const saved = record(paint.colorVar),
      bound = record(style.colorVar)
    if (!saved || !bound) continue
    const previous = resources.variables.colorAlias(saved),
      current = resources.variables.colorAlias(bound)
    if (previous && current && previous !== current)
      layer.raw = { ...raw, [key]: [{ ...paint, color: style.color, colorVar: bound }] }
  }
}

interface Placement {
  layer: Layer
  parent: string
  modes: VariableModes
  component?: string
}

interface InstanceLink {
  master: string
  parametricCircles: number
  stretch?: NonNullable<ReturnType<typeof stretchChild>>
  nested?: NestedText
  leaf?: true
  edits: Map<string, Partial<SceneNode>>
}

// Only direct, literal claims survive this fast path. Reject the entire link
// before cloning if any sibling claim needs contextual occurrence evaluation.
function literalEdit(layer: Layer, row: RuntimeMessage): Partial<SceneNode> | undefined {
  const edit: Partial<SceneNode> = {}
  for (const [field, value] of Object.entries(row)) {
    if (field === 'guidPath') continue
    if ((field === 'locked' || field === 'visible') && typeof value === 'boolean')
      edit[field] = value
    else if (field === 'opacity' && typeof value === 'number' && value >= 0 && value <= 1)
      edit.opacity = value
    else if (field === 'name' && typeof value === 'string') edit.name = value
    else if (field === 'textData' && layer.kind === 'TEXT') {
      const data = record(value)
      const base = record(layer.raw.textData)
      if (
        !data ||
        typeof data.characters !== 'string' ||
        Object.keys(data).length !== 1 ||
        (base && Object.keys(base).some((key) => key !== 'characters'))
      )
        return undefined
      edit.text = data.characters
    } else return undefined
  }
  return edit
}

// Restrict this class to a root claim that exactly repeats the already read placement.
// A child with similar fields is not a placement of this root.
function mirroredPlacement(placed: RuntimeMessage, row: RuntimeMessage) {
  if (row.autoLayoutAbsolutePos !== true || placed.autoLayoutAbsolutePos !== true) return undefined
  const edit: Partial<SceneNode> = { layoutPositioning: 'ABSOLUTE' }
  for (const [field, value] of Object.entries(row)) {
    if (field === 'guidPath' || field === 'autoLayoutAbsolutePos') continue
    if (!Object.hasOwn(placed, field) || placed[field] !== value) return undefined
    if (field === 'name' && typeof value === 'string') edit.name = value
    else if (field === 'stackChildPrimarySizing' && value === 'FIXED') edit.layoutGrow = 0
    else return undefined
  }
  return edit
}

function instanceTarget(
  layer: Layer,
  children: ReadonlyMap<string, Layer[]>,
  layers: ReadonlyMap<string, Layer>,
  resources: PixsoResources
): InstanceLink | undefined {
  if (layer.kind !== 'INSTANCE' || children.get(layer.id)?.length) return undefined
  const symbol = record(layer.raw.symbolData)
  const master = guid(symbol?.symbolID)
  if (!master) return undefined
  if (!children.get(master)?.length && !hasOverrides(layer.raw, () => false)) {
    const base = layers.get(master)
    if (base && !hasOverrides(base.raw) && fixedLeaf(layer.raw, base.raw, resources.blobs))
      return { master, leaf: true, parametricCircles: 0, edits: new Map() }
  }
  if (layer.raw.stackMode === 'VERTICAL' && list(layer.raw.componentPropRef).length === 1) {
    const base = layers.get(master)
    const nested = nestedText(layer, base, layers, children)
    const textSource = nested && layers.get(nested.text.source)
    const name = string(layer.raw.name)
    if (
      nested &&
      textSource &&
      name &&
      base &&
      !hasOverrides(base.raw) &&
      !hasOverrides({ ...layer.raw, componentPropRef: [] }, () => true) &&
      !hasOverrides({ ...textSource.raw, componentPropRef: [] })
    ) {
      const edit: Partial<SceneNode> = { name }
      if (nested.opacity !== undefined) edit.opacity = nested.opacity
      return { master, nested, edits: new Map([[master, edit]]), parametricCircles: 0 }
    }
  }
  if (layer.raw.stackMode === 'VERTICAL' && !hasOverrides(layer.raw, () => true)) {
    const base = layers.get(master)
    if (base && !hasOverrides(base.raw)) {
      const stretch = stretchChild(layer.raw, base, children, resources.blobs)
      const target = stretch && layers.get(stretch.id)
      if (stretch && target && !hasOverrides(target.raw))
        return { master, stretch, edits: new Map(), parametricCircles: 0 }
    }
  }
  let parametricCircles = 0
  const seen = new Set<string>()
  if (
    hasOverrides(layer.raw, (value) => {
      const row = record(value),
        id = singleAddress(row)
      if (!row || !id || seen.has(id)) return false
      seen.add(id)
      if (repeatsChild(row, master, layers)) return true
      const child = layers.get(id)
      if (!child || child.parent !== master) return false
      const outline = circleOutline(child.raw, row, resources.blobs)
      if (!outline) return false
      parametricCircles++
      return true
    })
  )
    return undefined
  const edits = new Map<string, Partial<SceneNode>>()
  for (const value of list(symbol?.symbolOverrides)) {
    const row = record(value)
    const id = singleAddress(row)
    if (!row || !id) return undefined
    const child = layers.get(id)
    if (!child || !layerTypes.has(child.kind) || (id !== master && child.parent !== master))
      return undefined
    const placement = id === master ? mirroredPlacement(layer.raw, row) : undefined
    const edit = placement ?? literalEdit(child, row)
    if (!edit || (id === master && !placement && !isEqual(edit, { name: layer.raw.name })))
      return undefined
    edits.set(id, { ...edits.get(id), ...edit })
  }
  return { master, edits, parametricCircles }
}

function layerType(layer: Layer, target: InstanceLink | undefined): NodeType {
  if (layer.kind === 'FRAME' && layer.raw.isStateGroup === true) return 'COMPONENT_SET'
  // Binding on an INSTANCE is an editor override. For nested properties prove
  // the placement's bindings match its master before making it an instance.
  if (layer.kind === 'INSTANCE' && (!target || target.nested || target.leaf)) return 'FRAME'
  return layerTypes.get(layer.kind) ?? 'FRAME'
}

class GraphBuilder {
  readonly graph = new SceneGraph()
  readonly nodeIds = new Map<string, string>()
  readonly visited = new Set<string>()
  private readonly componentStatus = new Map<string, boolean>()
  private readonly replacedPaints = new Set<string>()
  private readonly styles = new PixsoSharedStyles(this.graph)
  private readonly pending: {
    node: SceneNode
    layer: Layer
    target?: InstanceLink
    modes: VariableModes
    template: boolean
  }[] = []
  private readonly resources: PixsoResources

  constructor(
    archive: PixsoArchive,
    private readonly layers: ReadonlyMap<string, Layer>,
    private readonly children: ReadonlyMap<string, Layer[]>,
    private readonly note: ReportLoss,
    options: PixsoSceneOptions
  ) {
    for (const page of this.graph.getPages(true)) this.graph.deleteNode(page.id)
    this.resources = new PixsoResources(
      archive,
      this.graph,
      options.resolvePaintVariables,
      options.verifyOutline
    )
    this.resources.variables.install(this.graph, note)
    // Resolve each base layer once, before applying occurrence overrides. Only
    // replace the index entry's view; keep the archive and style objects intact.
    for (const layer of layers.values()) {
      if (layer.raw.styleType) continue
      // v10.04 elides false on instances too. Restore it on the base view only:
      // omission on an override still means to inherit the placed layer's clip.
      if (
        layer.kind === 'INSTANCE' &&
        archive.version.kiwi_version === 'v10.04' &&
        !Object.hasOwn(layer.raw, 'frameMaskDisabled')
      )
        layer.raw = { ...layer.raw, frameMaskDisabled: false }
      if (layer.raw.inheritFillStyleID || layer.raw.inheritStrokeStyleID) {
        const original = layer.raw
        applyBasePaintStyles(layer, this.resources)
        if (layer.raw !== original) this.replacedPaints.add(layer.id)
      }
      if (layer.kind !== 'TEXT' || !layer.raw.inheritTextStyleID) continue
      const fields = textStyleFields(layer.raw, this.resources, (kind) => note(kind, layer.id))
      if (fields) {
        layer.authoredText = layer.raw
        layer.raw = { ...layer.raw, ...fields }
      }
    }
  }

  private pushChildren(
    stack: Placement[],
    layerId: string,
    parent: string,
    modes: VariableModes,
    component?: string
  ) {
    const children = this.children.get(layerId) ?? []
    for (let index = children.length - 1; index >= 0; index--)
      stack.push({ layer: children[index], parent, modes, component })
  }

  addPage(layer: Layer) {
    const page = this.graph.addPage(string(layer.raw.name) ?? 'Page')
    const guides = readRulerGuides(layer.raw.guides, (issue) => this.note(issue, layer.id))
    if (layer.raw.internalOnly === true || guides.length)
      this.graph.updateNode(page.id, { internalOnly: layer.raw.internalOnly === true, guides })
    if (layer.raw.variableModeBySetMap)
      this.graph.updateNode(page.id, {
        variableModes: this.resources.variables.declaredModes(layer.raw, (issue) =>
          this.note(issue, layer.id)
        )
      })
    this.nodeIds.set(layer.id, page.id)
    this.visited.add(layer.id)
    const stack: Placement[] = []
    this.pushChildren(
      stack,
      layer.id,
      page.id,
      this.resources.variables.withModes(layer.raw, DEFAULT_MODES)
    )
    while (stack.length) {
      const item = stack.pop()
      if (item) this.addLayer(item, stack)
    }
  }

  private addLayer({ layer, parent, component, modes: inherited }: Placement, stack: Placement[]) {
    const { raw, kind, id } = layer
    if (this.visited.has(id)) return
    this.visited.add(id)
    if (isVariable(layer)) return
    if (kind === 'DOCUMENT' || kind === 'CANVAS') {
      this.note('nested-document-container', id)
      return
    }
    const target = instanceTarget(layer, this.children, this.layers, this.resources)
    const type = layerType(layer, target)
    const known = layerTypes.has(kind)
    if (!known) this.note(`layer:${kind}`, id)
    if (kind === 'INSTANCE' && this.children.get(id)?.length)
      this.note('instance-physical-children', id)
    noteSemantics(layer, this.note)
    if (component && (!known || kind === 'INSTANCE' || hasLayout(raw) || hasOverrides(raw)))
      this.componentStatus.set(component, false)
    const modes = this.resources.variables.withModes(raw, inherited)
    const node = this.graph.createNode(
      type,
      parent,
      layerFields(raw, type, this.resources, (issue) => this.note(issue, id), modes)
    )
    this.nodeIds.set(id, node.id)
    this.styles.register(layer, node, (issue) => this.note(issue, id))
    if (kind === 'INSTANCE' && !this.children.get(id)?.length)
      this.pending.push({ node, layer, target, modes, template: component !== undefined })
    if (type === 'COMPONENT') this.componentStatus.set(id, !hasLayout(raw) && !hasOverrides(raw))
    this.pushChildren(stack, id, node.id, modes, type === 'COMPONENT' ? id : component)
  }

  private suitableMaster(link: InstanceLink, instance: SceneNode) {
    const target = link.master
    const id = this.nodeIds.get(target),
      master = id ? this.graph.getNode(id) : undefined
    if (master?.type !== 'COMPONENT') return undefined
    if (link.leaf) {
      const base = this.layers.get(target)
      if (!base || this.replacedPaints.has(target) || !sameFixedLeaf(instance, master, base.raw))
        return
      return master
    }
    if (link.nested) {
      if (
        this.replacedPaints.has(link.master) ||
        this.replacedPaints.has(link.nested.visible.source)
      )
        return
      const raw = this.layers.get(link.master)?.raw
      if (
        !raw ||
        (raw.inheritFillStyleID && !master.fillStyleId) ||
        (raw.inheritStrokeStyleID && !master.strokeStyleId)
      )
        return
      for (const [source, field] of [
        ['fillPaints', 'fills'],
        ['strokePaints', 'strokes']
      ] as const)
        if (
          list(raw[source]).some(
            (p, i) => record(p)?.colorVar && !master.boundVariables[`${field}/${i}/color`]
          )
        )
          return
      const placed = this.layers.get(link.nested.visible.source)?.raw
      if (!placed) return
      // Reject malformed or foreign geometry even when decoding dropped it
      // and the two SceneNodes would otherwise look identical.
      const outline = !isEqual(raw.fillGeometry, placed.fillGeometry)
      if (
        outline &&
        (!capsule(raw, placed, this.resources.blobs) ||
          master.fillGeometry.length !== 1 ||
          instance.fillGeometry.length)
      )
        return
      const child = this.graph.getChildren(master.id)[0]
      if (
        !child ||
        child.type !== 'TEXT' ||
        child.id !== this.nodeIds.get(link.nested.text.source) ||
        master.childIds.length !== 1
      )
        return
      for (const field of Object.keys(master) as (keyof SceneNode)[]) {
        if (
          ['id', 'type', 'name', 'parentId', 'childIds', 'x', 'y', 'visible', 'source'].includes(
            field
          )
        )
          continue
        if (field === 'fillGeometry' && outline) continue
        if (
          field === 'opacity' &&
          link.nested.opacity !== undefined &&
          instance.opacity === link.nested.opacity
        )
          continue
        if (field === 'derivedLayout' && master.derivedLayout && instance.derivedLayout) {
          const box = (n: SceneNode) => ({
            ...n.derivedLayout,
            x: n.x,
            y: n.y,
            width: n.width,
            height: n.height
          })
          if (
            isEqual(master.derivedLayout, box(master)) &&
            isEqual(instance.derivedLayout, box(instance))
          )
            continue
        }
        if (!isEqual(master[field], instance[field])) return
      }
      return master
    }
    if (link.stretch) {
      const child = this.graph.getChildren(master.id)[0]
      if (
        !child?.fillStyleId ||
        child.id !== this.nodeIds.get(link.stretch.id) ||
        child.layoutAlignSelf !== 'STRETCH' ||
        master.childIds.length !== 1
      )
        return
      for (const field of Object.keys(master) as (keyof SceneNode)[]) {
        if (
          [
            'id',
            'type',
            'name',
            'parentId',
            'childIds',
            'x',
            'y',
            'width',
            'fillGeometry',
            'source'
          ].includes(field)
        )
          continue
        if (!isEqual(master[field], instance[field])) return
      }
      return master
    }
    if (!this.componentStatus.get(target)) return undefined
    return master.width === instance.width && master.height === instance.height ? master : undefined
  }

  private descendantCount(master: SceneNode, budget: number): number {
    const stack = [...master.childIds]
    let descendants = 0
    while (stack.length && descendants <= budget) {
      const id = stack.pop(),
        child = id ? this.graph.getNode(id) : undefined
      if (!child) continue
      descendants++
      for (const id of child.childIds) stack.push(id)
    }
    return descendants
  }

  private applyLinkedEdits(node: SceneNode, target: InstanceLink) {
    if (target.leaf) {
      recordInstanceOverride(this.graph, node.id, ['width', 'height'])
      return
    }
    if (target.stretch) {
      const copy = this.graph.getChildren(node.id)[0]
      const outline = target.stretch.outline
      this.graph.updateNode(copy.id, {
        width: node.width,
        ...(outline ? { fillGeometry: [structuredClone(outline)] } : {})
      })
      recordInstanceOverride(this.graph, node.id, ['width', 'height'])
      recordInstanceOverride(this.graph, copy.id, ['fillStyleId'])
      return
    }
    if (!target.edits.size) return
    const copies = new Map(
      this.graph.getChildren(node.id).map((child) => [child.componentId, child])
    )
    for (const [id, edit] of target.edits) {
      const source = this.nodeIds.get(id)
      const copy = id === target.master ? node : source && copies.get(source)
      if (!copy) throw new Error(`Missing linked Pixso copy ${id}`)
      this.graph.updateNode(copy.id, edit)
      recordInstanceOverride(this.graph, copy.id, Object.keys(edit))
    }
  }

  linkResources() {
    // The internal canvas may follow every consumer in file order.
    for (const [id, nodeId] of this.nodeIds) {
      const raw = this.layers.get(id)?.raw
      const node = this.graph.getNode(nodeId)
      if (!raw || !node) continue
      const note = (issue: string) => this.note(issue, id)
      if (!raw.styleType) this.styles.link(raw, node, note)
      if (raw.variableConsumptionMap)
        this.resources.variables.bindLayout(this.graph, node, raw, note)
      if (this.resources.resolvePaintVariables !== false)
        this.resources.variables.bindPaints(this.graph, node, raw, note)
    }
  }

  private singlePreview(layer: Layer, node: SceneNode) {
    const target = guid(record(layer.raw.symbolData)?.symbolID)
    if (!target || !this.componentStatus.get(target)) return
    const base = this.layers.get(target)
    const master = this.graph.getNode(this.nodeIds.get(target) ?? '')
    const children = this.children.get(target)
    if (
      !base ||
      !master ||
      children?.length !== 1 ||
      node.childIds.length !== 1 ||
      master.childIds.length !== 1
    )
      return
    const [child] = children
    const source = this.graph.getNode(master.childIds[0]),
      copy = this.graph.getNode(node.childIds[0])
    if (!source || !copy || source.id !== this.nodeIds.get(child.id)) return
    return { base, master, child, source, copy }
  }

  private linkSinglePreview(layer: Layer, node: SceneNode, recovery: PixsoInstanceRecovery) {
    const pair = this.singlePreview(layer, node)
    if (!pair) return
    const { base, master, child, source, copy } = pair
    if (
      recovery.plainRectangles &&
      child.kind === 'RECTANGLE' &&
      rectanglePlacement(layer.raw, base.raw, child.raw, this.resources.blobs) &&
      matchesRectanglePreview(master, node, source, copy)
    ) {
      this.graph.updateNode(copy.id, { componentId: source.id, fillGeometry: [] })
      this.graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
      recordInstanceOverride(this.graph, node.id, ['width', 'height'])
      return 'plain-rectangle'
    }
    if (recovery.plainLabels && child.kind === 'TEXT') {
      const proof = authoredLabel(
        layer.raw,
        base.raw,
        child.raw,
        recovery.naturalWidthLabels === true
      )
      if (!proof || !matchesLabelPreview(master, node, source, copy, proof)) return
      this.graph.updateNode(copy.id, { componentId: source.id })
      this.graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
      recordInstanceOverride(this.graph, node.id, ['width', 'height'])
      if (proof.opacity !== undefined) recordInstanceOverride(this.graph, node.id, ['opacity'])
      recordInstanceOverride(this.graph, copy.id, ['text'])
      return 'plain-label'
    }
  }

  private linkPlainHugLabel(layer: Layer, node: SceneNode) {
    const target = guid(record(layer.raw.symbolData)?.symbolID)
    if (!target) return false
    const base = this.layers.get(target)
    const master = this.graph.getNode(this.nodeIds.get(target) ?? '')
    const sources = this.children.get(target)
    if (!base || !master || sources?.length !== 2 || node.childIds.length !== 2) return false
    const [label, badge] = sources
    const leaf = this.children.get(badge.id)
    if (
      this.children.get(label.id)?.length ||
      leaf?.length !== 1 ||
      this.children.get(leaf[0].id)?.length
    )
      return false
    const [nested] = leaf
    const proof = provePlainHugLabel(
      layer.raw,
      base.raw,
      label.raw,
      badge.raw,
      nested.raw,
      this.resources.blobs
    )
    if (!proof) return false
    const shown = 'badgeVisible' in proof
    const pairs = [
      [label, node.childIds[0]],
      [badge, node.childIds[1]]
    ] as const
    const scenePairs = pairs.map(([source, copy]) => ({
      source: this.graph.getNode(this.nodeIds.get(source.id) ?? ''),
      copy: this.graph.getNode(copy)
    }))
    const [l, b] = scenePairs
    const n = {
      source: this.graph.getNode(this.nodeIds.get(nested.id) ?? ''),
      copy: b.copy && this.graph.getChildren(b.copy.id)[0]
    }
    if (!l.source || !l.copy || !b.source || !b.copy || !n.source || !n.copy) return false
    const plan = planPlainHugLabel(
      this.graph,
      this.resources.variables,
      { source: master, copy: node },
      { source: l.source, copy: l.copy },
      { source: b.source, copy: b.copy },
      { source: n.source, copy: n.copy },
      layer.raw,
      badge.raw,
      proof
    )
    if (!plan) return false
    const inherit = (target: SceneNode, bindings: Record<string, string>) =>
      this.graph.updateNode(target.id, {
        boundVariables: { ...target.boundVariables, ...bindings },
        variableBindingScales: {
          ...target.variableBindingScales,
          ...Object.fromEntries(Object.keys(bindings).map((k) => [k, 1]))
        }
      })
    inherit(b.source, plan.individual)
    inherit(b.copy, plan.individual)
    inherit(node, plan.gap)
    this.graph.updateNode(b.copy.id, {
      componentId: b.source.id,
      fillGeometry: b.source.fillGeometry,
      ...(shown ? { derivedLayout: null } : {})
    })
    this.graph.updateNode(n.copy.id, { componentId: n.source.id })
    this.graph.updateNode(l.copy.id, { componentId: l.source.id })
    this.graph.updateNode(node.id, {
      type: 'INSTANCE',
      componentId: master.id,
      // Imported layout metadata normally comes from the FIG reader. This proved PIX
      // profile also carries independent own-HUG and placed cross-axis stretch flags.
      // Pass their translation through the existing FIG layout snapshot path: the
      // fresh-frame writer otherwise replaces the saved HUG with FIXED on a fill axis.
      source: {
        ...node.source,
        fig: {
          ...node.source.fig,
          layout: {
            stackMode: 'HORIZONTAL',
            stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
            stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
            stackCounterAlignItems: node.counterAxisAlign,
            stackPrimaryAlignItems: node.primaryAxisAlign,
            stackSpacing: node.itemSpacing,
            stackHorizontalPadding: node.paddingLeft,
            stackVerticalPadding: node.paddingTop,
            stackPaddingRight: node.paddingRight,
            stackPaddingBottom: node.paddingBottom,
            stackChildAlignSelf: node.layoutAlignSelf,
            stackWrap: node.layoutWrap,
            stackCounterSpacing: node.counterAxisSpacing ?? undefined
          }
        }
      }
    })
    // The root size column and child placements are redundant HUG snapshots.
    recordInstanceOverride(this.graph, l.copy.id, ['text'])
    if (shown) recordInstanceOverride(this.graph, b.copy.id, ['visible'])
    return true
  }

  private linkDuplicateVectors(layer: Layer, node: SceneNode, boundWidth = false, painted = false) {
    const target = guid(record(layer.raw.symbolData)?.symbolID)
    if (!target || !this.componentStatus.get(target)) return false
    const base = this.layers.get(target)
    const master = this.graph.getNode(this.nodeIds.get(target) ?? '')
    const children = this.children.get(target)
    if (!base || !master || !children || children.length !== node.childIds.length) return false
    const raws = children.map((c) => c.raw)
    const paintProof = painted ? vectorPaintClaims(layer.raw, base.raw, raws) : undefined
    if (painted && !paintProof) return false
    const proof = paintProof ?? (boundWidth ? rootWidthAlias(layer.raw, base.raw, raws) : undefined)
    const needsWidth = boundWidth || paintProof?.widthBinding
    const alias =
      needsWidth &&
      proof &&
      this.resources.variables.exactLengthAliases(layer.raw, ['width'])?.width
    if (needsWidth) {
      const width = alias && this.graph.resolveNumberVariableForNode(node.id, alias)
      if (!alias || !proof || node.width !== proof.width || width !== node.width) return false
    } else if (!paintProof && !duplicateVectorCache(layer.raw, base.raw, raws)) return false
    const pairs = this.graph.getChildren(master.id).flatMap((source, i) => {
      const copy = this.graph.getNode(node.childIds[i])
      const original = children[i]
      return copy && original && this.nodeIds.get(original.id) === source.id
        ? [{ source, copy }]
        : []
    })
    const preset = proof?.masterPreset
    const settings =
      preset &&
      extractExportSettings({ exportSettings: preset } as Parameters<
        typeof extractExportSettings
      >[0])
    if (preset && settings?.length !== 1) return false
    const sceneMaster =
      proof && settings && isEqual(master.exportSettings, settings)
        ? { ...master, exportSettings: [] }
        : master
    const paintPlans = pairs.map(({ source, copy }, index) =>
      compareVectorPaint(
        this.graph,
        this.resources.variables,
        source,
        copy,
        paintProof?.children.get(children[index].id)
      )
    )
    const proven = paintPlans.filter((plan) => plan !== undefined)
    if (proven.length !== pairs.length) return false
    const normalized = proven.map(({ view: copy }, index) => ({
      source: pairs[index].source,
      copy
    }))
    if (!matchesDuplicateVectorPreview(sceneMaster, node, normalized)) return false
    if (preset && settings)
      this.graph.updateNode(master.id, {
        exportSettings: settings,
        source: {
          ...master.source,
          fig: {
            ...master.source.fig,
            rawNodeFields: { ...master.source.fig.rawNodeFields, exportSettings: preset }
          }
        }
      })
    for (const { source, copy } of pairs) this.graph.updateNode(copy.id, { componentId: source.id })
    this.graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
    if (alias) this.graph.bindVariable(node.id, 'width', alias)
    for (const [index, { claims }] of proven.entries()) {
      if (claims.length) recordInstanceOverride(this.graph, pairs[index].copy.id, claims)
    }
    if (Object.hasOwn(layer.raw, 'visible'))
      recordInstanceOverride(this.graph, node.id, ['visible'])
    return true
  }

  private linkDualLabelSwatch(layer: Layer, node: SceneNode, issues: ReadonlySet<string>) {
    const target = guid(record(layer.raw.symbolData)?.symbolID)
    const base = target && this.layers.get(target)
    const master = target && this.graph.getNode(this.nodeIds.get(target) ?? '')
    const direct = target && this.children.get(target)
    if (
      !base ||
      !master ||
      !direct ||
      direct.length !== 3 ||
      master.childIds.length !== 3 ||
      node.childIds.length !== 3
    )
      return false
    const copies = this.graph.getChildren(node.id)
    const pairs = this.graph.getChildren(master.id).flatMap((source, index) => {
      const original = direct[index],
        copy = copies[index]
      return original &&
        copy &&
        !this.children.get(original.id)?.length &&
        source.id === this.nodeIds.get(original.id)
        ? [{ source, copy, raw: original.raw }]
        : []
    })
    const proof = dualLabelSwatch(
      layer.raw,
      base.raw,
      master,
      node,
      pairs,
      this.resources.blobs,
      issues,
      (id) => {
        const style = this.graph.getNode(this.nodeIds.get(id) ?? '')
        if (style?.sharedStyleType === 'FILL')
          return { paints: this.resources.fillStylePaints(id), id: style.source.id ?? null }
      },
      (value) => this.resources.variables.localColorAlias(value)
    )
    if (!proof || typeof proof === 'string') {
      if (proof) this.note(`dual-label-swatch:${proof}`, layer.id)
      return false
    }
    for (const { source, copy } of pairs)
      this.graph.updateNode(copy.id, {
        componentId: source.id,
        ...(copy.type === 'RECTANGLE' ? { fillGeometry: [] } : {})
      })
    this.graph.updateNode(node.id, { type: 'INSTANCE', componentId: master.id })
    for (const { copy } of pairs)
      recordInstanceOverride(
        this.graph,
        copy.id,
        copy.type === 'TEXT' ? ['text'] : ['fills', 'fillStyleId']
      )
    this.note('instance-linked-dual-label-swatch', layer.id)
    return true
  }

  populateInstances(recovery: PixsoInstanceRecovery = {}) {
    const candidates: { node: SceneNode; layer: Layer; count: number; template?: boolean }[] = []
    const direct: typeof candidates = []
    let budget = MAX_INSTANCE_COPIES
    const badgeSourceBindings = new Map<string, () => void>()
    const typeOf = (layer: Layer) => {
      if (layer.kind === 'INSTANCE' || layer.kind === 'SYMBOL') return 'FRAME'
      return layerTypes.get(layer.kind)
    }
    const preview = new PixsoOccurrencePreview(
      this.graph,
      this.layers,
      this.children,
      this.resources,
      this.styles,
      typeOf,
      MAX_PREVIEW_LAYERS
    )
    // Placed designs are more useful than previews inside a master template.
    this.pending.sort((a, b) => Number(a.template) - Number(b.template))
    for (const { node, layer, target, modes, template } of this.pending) {
      const master = target ? this.suitableMaster(target, node) : undefined
      const count = master ? this.descendantCount(master, budget) : 0
      const properties =
        target?.nested && master && count <= budget
          ? propertyPlan(target.nested, this.graph, this.nodeIds, node)
          : undefined
      if (target && master && count <= budget && (!target.nested || properties)) {
        if (target.leaf) {
          this.graph.updateNode(node.id, { type: 'INSTANCE' })
          this.note('instance-linked-fixed-leaf', layer.id)
        }
        if (properties) {
          this.graph.updateNode(node.id, { type: 'INSTANCE' })
          for (const [id, edit] of properties) this.graph.updateNode(id, edit)
          this.note('instance-linked-nested-text', layer.id)
        }
        this.graph.updateNode(node.id, { componentId: master.id })
        populateInstanceChildren(this.graph, node.id, master.id)
        this.applyLinkedEdits(node, target)
        if (target.stretch) this.note('instance-linked-stretch', layer.id)
        if (target.parametricCircles) this.note('instance-parametric-circle', layer.id)
        budget -= count
      } else {
        if (node.type !== 'FRAME') this.graph.updateNode(node.id, { type: 'FRAME' })
        let rejected = false,
          directRejected = false
        const issues = new Set<string>()
        const expanded = preview.expand(node.id, layer.raw, modes, (issue) => {
          issues.add(issue)
          this.note(issue, layer.id)
          if (!['instance-cache-fields-not-applied', 'text-glyphs-local-proof'].includes(issue))
            directRejected = true
          if (
            ![
              'instance-cache-fields-not-applied',
              'instance-override-fields-not-applied',
              'paint-binding-local-value',
              'style-local-value',
              'text-glyphs-local-proof'
            ].includes(issue)
          )
            rejected = true
        })
        const single =
          (recovery.plainRectangles || recovery.plainLabels) &&
          expanded === 1 &&
          !template &&
          budget > 0 &&
          issues.size === 0 &&
          this.linkSinglePreview(layer, node, recovery)
        if (single) {
          this.note(`instance-linked-${single}`, layer.id)
          --budget
          continue
        }
        if (
          recovery.duplicateVectorCache &&
          expanded > 0 &&
          expanded <= budget &&
          !template &&
          [...issues].every((issue) => issue === 'instance-cache-fields-not-applied') &&
          this.linkDuplicateVectors(layer, node)
        ) {
          this.note('instance-linked-duplicate-vector-cache', layer.id)
          budget -= expanded
          continue
        }
        if (
          recovery.unitVectorWidth &&
          expanded > 0 &&
          expanded <= budget &&
          !template &&
          issues.has('instance-override-fields-not-applied') &&
          [...issues].every(
            (k) =>
              k === 'instance-cache-fields-not-applied' ||
              k === 'instance-override-fields-not-applied'
          ) &&
          this.linkDuplicateVectors(layer, node, true)
        ) {
          this.note('instance-linked-unit-vector-width', layer.id)
          budget -= expanded
          continue
        }
        if (
          recovery.vectorPaintOverrides &&
          expanded > 0 &&
          expanded <= budget &&
          !template &&
          [...issues].every(
            (k) =>
              k === 'instance-cache-fields-not-applied' ||
              k === 'instance-override-fields-not-applied'
          ) &&
          this.linkDuplicateVectors(layer, node, false, true)
        ) {
          this.note('instance-linked-vector-paint', layer.id)
          budget -= expanded
          continue
        }
        if (
          recovery.dualLabelSwatch &&
          expanded === 3 &&
          expanded <= budget &&
          !template &&
          this.linkDualLabelSwatch(layer, node, issues)
        ) {
          budget -= expanded
          continue
        }
        if (
          recovery.plainHugLabels &&
          expanded === 3 &&
          expanded <= budget &&
          !template &&
          [...issues].every((issue) => issue === 'text-glyphs-local-proof') &&
          this.linkPlainHugLabel(layer, node)
        ) {
          this.note('instance-linked-plain-hug-label', layer.id)
          budget -= expanded
          continue
        }
        if (
          recovery.headingDivider &&
          expanded === 5 &&
          expanded <= budget &&
          !template &&
          issues.size === 0 &&
          layer.raw.stackMode === 'VERTICAL' &&
          layer.raw.stackPrimarySizing === 'RESIZE_TO_FIT' &&
          layer.raw.stackCounterSizing === 'FIXED'
        ) {
          const stage = linkHeadingDivider(
            {
              graph: this.graph,
              nodeIds: this.nodeIds,
              layers: this.layers,
              children: this.children,
              blobs: this.resources.blobs,
              replacedPaints: this.replacedPaints,
              variables: this.resources.variables,
              badgeSourceBindings
            },
            layer,
            node
          )
          if (stage === 'linked') {
            this.note('instance-linked-heading-divider', layer.id)
            budget -= expanded
            continue
          }
        }
        const hug =
          recovery.hugLabels &&
          !rejected &&
          (([9, 10, 23].includes(expanded) &&
            list(layer.raw.componentPropAssignment).length === 3) ||
            (expanded === 5 && [1, 2].includes(list(layer.raw.componentPropAssignment).length)) ||
            (expanded === 3 &&
              list(layer.raw.componentPropAssignment).length === 2 &&
              list(record(layer.raw.symbolData)?.symbolOverrides).length === 3))
        const simple = expanded && !template && !directRejected && assignments(layer.raw).length
        if (hug) candidates.push({ node, layer, count: expanded, template })
        else if (simple) direct.push({ node, layer, count: expanded })
        else if (expanded) this.note('instance-materialized-as-frame', layer.id)
      }
    }
    const context = {
      graph: this.graph,
      nodeIds: this.nodeIds,
      layers: this.layers,
      children: this.children,
      replacedPaints: this.replacedPaints
    }
    for (const { node, layer, count } of direct) {
      const edits = count <= budget && assignedValues(context, layer, node, count)
      if (!edits) {
        this.note('instance-materialized-as-frame', layer.id)
        continue
      }
      for (const [id, edit] of edits) this.graph.updateNode(id, edit)
      recordInstanceOverride(this.graph, node.id, ['name'])
      budget -= count
      this.note('instance-linked-assigned-values', layer.id)
    }
    if (candidates.length) {
      const linked = attachHugLabels(
        {
          variables: this.resources.variables,
          graph: this.graph,
          nodeIds: this.nodeIds,
          layers: this.layers,
          children: this.children,
          blobs: this.resources.blobs,
          replacedPaints: this.replacedPaints
        },
        candidates,
        budget,
        recovery.slots === true
      )
      for (const { layer } of candidates)
        this.note(
          linked.has(layer.id) ? 'instance-linked-hug-label' : 'instance-materialized-as-frame',
          layer.id
        )
    }
    for (const apply of badgeSourceBindings.values()) apply()
  }
}

/** Interpret stored placement without recalculating it, and report unmapped semantics. */
export function buildPixsoScene(
  archive: PixsoArchive,
  options: PixsoSceneOptions = {}
): PixsoSceneResult {
  if (!Array.isArray(archive.message.pixsoNodes)) throw new Error('PixsoMsg has no layer array')
  const diagnostics = new Map<string, { kind: string; count: number; examples: string[] }>()
  const note: ReportLoss = (kind, id) => {
    const item = diagnostics.get(kind) ?? { kind, count: 0, examples: [] }
    item.count++
    if (item.examples.length < 5) item.examples.push(id)
    diagnostics.set(kind, item)
  }
  const nodes = indexLayers(archive.message.pixsoNodes, note)
  const { children, pages } = indexChildren(nodes)
  if (!pages.length) throw new Error('Pixso document has no root pages')
  const builder = new GraphBuilder(archive, nodes, children, note, options)
  for (const page of pages) builder.addPage(page)
  for (const layer of nodes.values()) {
    if (!builder.visited.has(layer.id) && layer.kind !== 'DOCUMENT' && !isVariable(layer))
      note('unreachable-layer', layer.id)
  }
  builder.linkResources()
  builder.populateInstances(options.recovery)
  if (!builder.graph.getPages().length) builder.graph.addPage('Page 1')
  return { graph: builder.graph, nodeIds: builder.nodeIds, diagnostics: [...diagnostics.values()] }
}

export async function readPixsoScene(
  bytes: Uint8Array,
  options?: PixsoSceneOptions
): Promise<PixsoSceneResult> {
  return buildPixsoScene(await readPixsoArchive(bytes), options)
}
