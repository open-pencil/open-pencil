import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph } from '@open-pencil/scene-graph'

import { readPixsoArchive, type PixsoArchive } from './index'
import { layerFields, PixsoResources } from './scene/fields'
import type { VerifyOutline } from './scene/glyphs'
import { readRulerGuides } from './scene/guides'
import type { PendingInstance, ReportLoss } from './scene/instance/links'
import { populateInstances } from './scene/instance/population'
import { hasOverrides, instanceTarget, layerType, layerTypes } from './scene/instance/target'
import { linearLayout } from './scene/layout'
import { withoutPropertyPlaceholders } from './scene/properties'
import type { PixsoInstanceRecovery } from './scene/reader/preview-recovery'
import { PixsoSharedStyles } from './scene/styles'
import { textStyleFields } from './scene/text-style'
import { DEFAULT_MODES, type VariableModes } from './scene/variables'
import { guid, list, record, string, type PixsoLayer as Layer } from './scene/wire'

export interface PixsoImportDiagnostic {
  readonly kind: string
  readonly count: number
  readonly examples: readonly string[]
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

function isVariable({ kind }: Layer) {
  return kind === 'VARIABLE' || kind === 'VARIABLE_SET'
}

function hasLayout(raw: RuntimeMessage) {
  return Object.hasOwn(raw, 'stackMode') && raw.stackMode !== 'NONE'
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

class GraphBuilder {
  readonly graph = new SceneGraph()
  readonly nodeIds = new Map<string, string>()
  private readonly visited = new Set<string>()
  private readonly componentStatus = new Map<string, boolean>()
  private readonly nestedComponents: [child: string, parent: string][] = []
  private readonly replacedPaints = new Set<string>()
  private readonly styles = new PixsoSharedStyles(this.graph)
  private readonly pending: PendingInstance[] = []
  // Recovery may still install these declarations. Aggregate only the source
  // IDs left after all placements and deferred master edits have committed.
  private readonly pendingProperties = new Set<string>()
  private readonly pendingBindings = new Set<string>()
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

  private addPage(layer: Layer) {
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

  private indexTemplate({ id, raw, kind }: Layer, component?: string) {
    if (!component && kind !== 'SYMBOL') return undefined
    const simple = !hasLayout(raw) && !hasOverrides(raw)
    if (component && (!simple || kind === 'INSTANCE' || !layerTypes.has(kind)))
      this.componentStatus.set(component, false)
    if (kind !== 'SYMBOL') return component
    this.componentStatus.set(id, simple)
    if (component) this.nestedComponents.push([id, component])
    return id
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
    if (!layerTypes.has(kind)) this.note(`layer:${kind}`, id)
    if (kind === 'INSTANCE' && this.children.get(id)?.length)
      this.note('instance-physical-children', id)
    this.noteSemantics(layer)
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
    this.pushChildren(stack, id, node.id, modes, this.indexTemplate(layer, component))
  }

  private noteSemantics({ raw, id }: Layer) {
    if (hasLayout(raw) && !linearLayout(raw.stackMode)) this.note('auto-layout', id)
    if (list(raw.prototypeInteractions).length) this.note('prototype-interactions', id)
    if (list(raw.componentPropDef).length || list(raw.componentPropRef).length)
      this.pendingProperties.add(id)
  }

  private linkResources() {
    // The internal canvas may follow every consumer in file order.
    for (const [id, nodeId] of this.nodeIds) {
      const raw = this.layers.get(id)?.raw
      const node = this.graph.getNode(nodeId)
      if (!raw || !node) continue
      const note = (issue: string) => this.note(issue, id)
      if (!raw.styleType) this.styles.link(raw, node, note)
      if (raw.variableConsumptionMap && !this.resources.variables.bindLayout(this.graph, node, raw))
        this.pendingBindings.add(id)
      if (this.resources.resolvePaintVariables !== false)
        this.resources.variables.bindPaints(this.graph, node, raw, note)
    }
  }

  build(pages: readonly Layer[], recovery?: PixsoInstanceRecovery) {
    for (const page of pages) this.addPage(page)
    for (const layer of this.layers.values()) {
      if (!this.visited.has(layer.id) && layer.kind !== 'DOCUMENT' && !isVariable(layer))
        this.note('unreachable-layer', layer.id)
    }
    // Physical traversal visits parents first. Propagate incomplete templates
    // outwards before any page placement can clone one of their ancestors.
    for (const [child, parent] of this.nestedComponents.reverse()) {
      if (!this.componentStatus.get(child)) this.componentStatus.set(parent, false)
    }
    this.linkResources()
    populateInstances(
      {
        graph: this.graph,
        nodeIds: this.nodeIds,
        layers: this.layers,
        children: this.children,
        resources: this.resources,
        componentStatus: this.componentStatus,
        replacedPaints: this.replacedPaints,
        pendingProperties: this.pendingProperties,
        pendingBindings: this.pendingBindings,
        note: this.note
      },
      this.styles,
      this.pending,
      recovery
    )
    for (const id of this.pendingProperties) this.note('component-properties', id)
    for (const id of this.pendingBindings) this.note('variable-bindings', id)
    if (!this.graph.getPages().length) this.graph.addPage('Page 1')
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
  builder.build(pages, options.recovery)
  return { graph: builder.graph, nodeIds: builder.nodeIds, diagnostics: [...diagnostics.values()] }
}

export async function readPixsoScene(
  bytes: Uint8Array,
  options?: PixsoSceneOptions
): Promise<PixsoSceneResult> {
  return buildPixsoScene(await readPixsoArchive(bytes), options)
}
