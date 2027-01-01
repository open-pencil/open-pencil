/* eslint-disable max-lines -- SceneGraph is the facade over the domain modules */
import { omit, omitBy, pick } from 'es-toolkit/object'
import { isEmptyObject, isEqual, isUndefined } from 'es-toolkit/predicate'

import { removeStaleBindings } from './bindings'
import { BufferedSceneEmitter } from './buffered-events'
import { ComponentNodeIndex } from './components/node-index'
import { CONNECTOR_END_FIELDS, reparentedEnds, resolvedEnd } from './connectors/ends'
import {
  getAbsolutePosition,
  getNodeLocalMatrix,
  getParentWorldMatrix,
  isTranslationOnly
} from './coordinate'
import { cloneNodeProps, type NodeCloneMode } from './copy'
import { bindNodeEvents } from './events'
import { TRANSFORM_FIELDS } from './fields/geometry'
import { LAYOUT_AFFECTING_KEYS } from './fields/layout'
import { isGeneratedFrame, withGeneratedFrameSize } from './generated'
import * as HitTest from './hit-test'
import { generateId } from './ids'
import * as Instances from './instances'
import { isInstanceLayerId } from './instances/layer-ids'
import { mapInteractionReferences, resolvedInteractions } from './interactions'
import { layoutVersionChanges } from './layout/version'
import { LayoutWrites } from './layout/writes'
import Matrix from './matrix'
import { CONTAINER_TYPES, createDefaultNode, isSharedEmpty } from './node-defaults'
import { updateNodePreview, type NodePreviewObserver } from './preview'
import type { Color, Rect, Vector } from './primitives'
import { SharedStyleIndex } from './shared-style-index'
import { markSourceFieldsEdited } from './source-metadata'
import { reparentedChanges } from './stretch'
import { strokeLineChanges } from './strokes'
import { TextLinkIndex } from './text/link-index'
import { newTextNameChanges, textNameChanges } from './text/name'
import { textCacheInvalidationChanges } from './text/picture'
import { remapCopiedReferences } from './transfer/copied'
import { TiltedLayerIndex } from './transform3d/layers'
import type { DrawnPoint } from './transform3d/points'
import type {
  ColorProfile,
  DocumentKind,
  EnabledLibraryBinding,
  NodeChangeObserver,
  NodeType,
  SceneGraphEventHandlers,
  SceneNode,
  SharedStyleType,
  Variable,
  VariableCollection,
  VariableType,
  VariableValue,
  VariableLiteral
} from './types'
import * as Variables from './variables'
import { normalizeVectorNetwork } from './vector-network'

function indexedComponentId(node: SceneNode): string | null {
  return node.type === 'INSTANCE' ? node.componentId : null
}

/** Scopes that graph methods check while a caller's callback runs; scopes nest. */
type GraphScope =
  | 'preview'
  | 'sourceMetadata'
  | 'importedState'
  | 'layout'
  | 'derivedLayout'
  | 'componentDerived'
  | 'peerChanges'

/**
 * Adds a child to the end of a layer's children. A layer without children shares the empty list
 * (`createDefaultNode`), which is frozen, so its first child starts a list of its own.
 */
function appendChildId(parent: SceneNode, id: string): void {
  if (isSharedEmpty(parent.childIds)) parent.childIds = [id]
  else parent.childIds.push(id)
}

/** What one `renameNodes` call changes, read before anything changes. */
interface RenamePlan {
  /** The renamed nodes, parents first. */
  byDepth: Array<{ node: SceneNode; from: string; to: string }>
  /** Each renamed node's new id, by its old one. */
  sources: ReadonlyMap<string, string>
  renamedNodes: ReadonlySet<SceneNode>
  /** The nodes whose child lists name a renamed node. */
  lists: ReadonlySet<SceneNode>
  /** Children that keep their ids under a renamed parent. */
  movedChildren: readonly SceneNode[]
  /** Layers whose connector ends, links, or interactions name a renamed node, and what they become. */
  followers: Array<{ node: SceneNode; changes: Partial<SceneNode> }>
}

export class SceneGraph {
  nodes = new Map<string, SceneNode>()
  images = new Map<string, Uint8Array>()
  /** Video clips by the `videoHash` paints name them by; nothing draws them, a save keeps them. */
  videos = new Map<string, Uint8Array>()
  variables = new Map<string, Variable>()
  variableCollections = new Map<string, VariableCollection>()
  rootId: string
  figKiwiVersion: number | null = null
  /** Deflated kiwi schema bytes from the original .fig file, preserved for roundtrip fidelity. */
  figSchemaDeflated: Uint8Array | null = null
  documentColorSpace: ColorProfile = 'srgb'
  documentKind: DocumentKind = 'design'
  enabledLibraries = new Map<string, EnabledLibraryBinding>()
  readonly emitter = new BufferedSceneEmitter()
  private absPosCache = new Map<string, Vector>()
  private readonly scopeDepths: Record<GraphScope, number> = {
    preview: 0,
    sourceMetadata: 0,
    importedState: 0,
    layout: 0,
    derivedLayout: 0,
    componentDerived: 0,
    peerChanges: 0
  }
  private previewObservers: NodePreviewObserver[] = []
  private readonly changeObservers = new Set<NodeChangeObserver>()
  /** How many waits outside the edit each recorder is paused for. */
  private readonly outsideWaits = new Map<NodeChangeObserver, number>()
  private outsideWrites = 0
  private importedIdGenerator: (() => string) | undefined
  private layoutWrites: LayoutWrites | null = null
  positionPreviewVersion = 0
  instanceIndex = new Map<string, Set<string>>()
  /** Every connector in the graph, so routing need not scan every layer. */
  connectorIds = new Set<string>()
  readonly sharedStyleIndex = new SharedStyleIndex(() => this.nodes)
  readonly componentNodeIndex = new ComponentNodeIndex(() => this.nodes)
  private readonly textLinks = new TextLinkIndex(() => this.nodes)
  private readonly tiltedLayers = new TiltedLayerIndex(() => this.nodes)

  constructor(private readonly idGenerator: () => string = generateId) {
    const root = createDefaultNode(this.idGenerator, 'FRAME', {
      name: 'Document',
      width: 0,
      height: 0
    })
    this.rootId = root.id
    this.nodes.set(root.id, root)

    this.addPage('Page 1')
  }
  addPage(name: string): SceneNode {
    return this.createNode('CANVAS', this.rootId, { name, width: 0, height: 0 })
  }

  getPages(includeInternal = false): SceneNode[] {
    return this.getChildren(this.rootId).filter(
      (n) => n.type === 'CANVAS' && (includeInternal || !n.internalOnly)
    )
  }
  getAllNodes(): Iterable<SceneNode> {
    return this.nodes.values()
  }
  /** Every component and component set, on any page, without reading the other layers. */
  getComponentNodes(): SceneNode[] {
    return this.componentNodeIndex.components()
  }
  getNode(id: string): SceneNode | undefined {
    return this.nodes.get(id)
  }
  onNodeEvents(handlers: SceneGraphEventHandlers): () => void {
    return bindNodeEvents(this.emitter, handlers)
  }

  /**
   * Tells `observer` about each node an edit adds and, before it changes, each node, variable,
   * and collection it is about to change, so a recorder can keep it as it was. Unlike node events
   * these are never buffered. Graph methods report what they change; code that writes into a
   * node, variable, or collection directly reports it with `willChangeNode`,
   * `willChangeVariable`, or `willChangeCollection` first.
   */
  observeNodeChanges(observer: NodeChangeObserver): () => void {
    this.changeObservers.add(observer)
    return () => this.changeObservers.delete(observer)
  }

  /**
   * Waits for `promise`, such as a font or an image download an edit needs, outside the edit in
   * progress: what changes meanwhile, such as the user's or a collaborator's edit, is not recorded
   * as the waiting edit's. Only for code that writes nothing itself until the wait ends.
   */
  async waitOutsideEdit<T>(promise: Promise<T>): Promise<T> {
    const resume = this.pauseOpenEdits()
    try {
      return await promise
    } finally {
      resume()
    }
  }

  /**
   * Runs `write`, a change someone else makes, such as a collaborator's arriving or an undo,
   * outside every edit in progress, so none records it as its own.
   */
  runOutsideEdits<T>(write: () => T): T {
    const resume = this.pauseOpenEdits()
    this.outsideWrites++
    try {
      return write()
    } finally {
      this.outsideWrites--
      resume()
    }
  }

  /** Whether a write run with `runOutsideEdits`, such as a collaborator's change, is in progress. */
  get isWritingOutsideEdits(): boolean {
    return this.outsideWrites > 0
  }

  /**
   * Runs `write`, a collaborator's change arriving, outside every edit in progress. The change
   * already holds what the collaborator's edit derived from it, such as the layers its component's
   * instances gained, so this graph must not derive them again under ids of its own.
   */
  applyPeerChangesDuring<T>(write: () => T): T {
    return this.withScope('peerChanges', () => this.runOutsideEdits(write))
  }

  /** Whether a collaborator's change is being applied (`applyPeerChangesDuring`). */
  get isApplyingPeerChanges(): boolean {
    return this.scopeDepths.peerChanges > 0
  }

  /**
   * Pauses the recorders open now, and only those, until the returned function resumes them: a
   * recorder that opens while an earlier pause is still pending, such as during a script's load
   * left unawaited, pauses for its own waits and is not resumed by the earlier one.
   */
  private pauseOpenEdits(): () => void {
    const paused = [...this.changeObservers]
    for (const observer of paused) {
      const waits = this.outsideWaits.get(observer) ?? 0
      if (waits === 0) observer.pause?.()
      this.outsideWaits.set(observer, waits + 1)
    }
    return () => {
      for (const observer of paused) {
        const waits = (this.outsideWaits.get(observer) ?? 1) - 1
        if (waits > 0) {
          this.outsideWaits.set(observer, waits)
          continue
        }
        this.outsideWaits.delete(observer)
        if (this.changeObservers.has(observer)) observer.resume?.()
      }
    }
  }

  /** Tells `observeNodeChanges` observers that `node` is about to change. */
  willChangeNode(node: SceneNode | undefined): void {
    if (!node) return
    for (const observer of this.changeObservers) observer.before(node)
  }

  /**
   * Tells `observeNodeChanges` observers that the variable `id` is about to change, be added, or
   * be removed. Graph methods report the variables they change; code that writes into one
   * directly reports it first.
   */
  willChangeVariable(id: string): void {
    for (const observer of this.changeObservers) observer.beforeRecord?.('variable', id)
  }

  /** As `willChangeVariable`, for the collection `id`. */
  willChangeCollection(id: string): void {
    for (const observer of this.changeObservers) observer.beforeRecord?.('collection', id)
  }

  countDescendants(nodeId: string): number {
    const node = this.nodes.get(nodeId)
    if (!node) return 0
    let count = 0
    const stack = [...node.childIds]
    while (stack.length > 0) {
      const id = stack.pop()
      if (id === undefined) break
      count++
      const child = this.nodes.get(id)
      if (child) {
        for (const childId of child.childIds) {
          stack.push(childId)
        }
      }
    }
    return count
  }
  addVariable(variable: Variable): void {
    Variables.addVariable(this, variable)
  }
  removeVariable(id: string): void {
    Variables.removeVariable(this, id)
  }
  deleteVariable(id: string): void {
    Variables.deleteVariable(this, id)
  }
  addCollection(collection: VariableCollection): void {
    Variables.addCollection(this, collection)
  }
  createVariable(
    name: string,
    type: VariableType,
    collectionId: string,
    value?: VariableValue
  ): Variable {
    return Variables.createVariable(
      this,
      () => this.generateEntityId(),
      name,
      type,
      collectionId,
      value
    )
  }

  createCollection(name: string): VariableCollection {
    // The collection and its default mode are both created before either is registered.
    const issued = new Set<string>()
    return Variables.createCollection(this, () => this.generateEntityId(issued), name)
  }

  createMode(collectionId: string, name: string, sourceModeId?: string): string | undefined {
    return Variables.createMode(
      this,
      () => this.generateEntityId(),
      collectionId,
      name,
      sourceModeId
    )
  }

  removeCollection(id: string): void {
    Variables.removeCollection(this, id)
  }

  deleteCollection(id: string): void {
    Variables.deleteCollection(this, id)
  }

  getNodeVariableModeId(nodeId: string, collectionId: string): string {
    return Variables.getNodeVariableModeId(this, nodeId, collectionId)
  }

  addMode(collectionId: string, modeId: string, name: string, sourceMode?: string): void {
    Variables.addMode(this, collectionId, modeId, name, sourceMode)
  }

  removeMode(collectionId: string, modeId: string): void {
    Variables.removeMode(this, collectionId, modeId)
  }

  renameMode(collectionId: string, modeId: string, name: string): void {
    Variables.renameMode(this, collectionId, modeId, name)
  }

  setDefaultMode(collectionId: string, modeId: string): void {
    Variables.setDefaultMode(this, collectionId, modeId)
  }

  resolveVariable(
    variableId: string,
    modeId?: string,
    visited?: Set<string>
  ): VariableLiteral | undefined {
    return Variables.resolveVariable(this, variableId, modeId, visited)
  }

  resolveColorVariable(variableId: string): Color | undefined {
    return Variables.resolveColorVariable(this, variableId)
  }

  resolveNumberVariable(variableId: string): number | undefined {
    return Variables.resolveNumberVariable(this, variableId)
  }

  resolveColorVariableForNode(nodeId: string, variableId: string): Color | undefined {
    return Variables.resolveColorVariableForNode(this, nodeId, variableId)
  }

  resolveNumberVariableForNode(nodeId: string, variableId: string): number | undefined {
    return Variables.resolveNumberVariableForNode(this, nodeId, variableId)
  }

  resolveVariableForNode(nodeId: string, variableId: string): VariableLiteral | undefined {
    return Variables.resolveVariableForNode(this, nodeId, variableId)
  }

  resolveStringVariableForNode(nodeId: string, variableId: string): string | undefined {
    return Variables.resolveStringVariableForNode(this, nodeId, variableId)
  }

  getVariablesForCollection(collectionId: string): Variable[] {
    return Variables.getVariablesForCollection(this, collectionId)
  }

  getVariablesByType(type: VariableType): Variable[] {
    return Variables.getVariablesByType(this, type)
  }

  /** Every variable but the deleted ones, which only their bindings still reach. */
  getLiveVariables(): Variable[] {
    return Variables.liveVariables(this)
  }

  /** Every collection but the deleted ones. */
  getLiveCollections(): VariableCollection[] {
    return Variables.liveCollections(this)
  }

  bindVariable(nodeId: string, field: string, variableId: string): void {
    Variables.bindVariable(this, nodeId, field, variableId)
  }

  unbindVariable(nodeId: string, field: string): void {
    Variables.unbindVariable(this, nodeId, field)
  }

  getChildren(id: string): SceneNode[] {
    const node = this.nodes.get(id)
    if (!node) return []
    return node.childIds
      .map((cid) => this.nodes.get(cid))
      .filter((n): n is SceneNode => n !== undefined)
  }

  isContainer(id: string): boolean {
    const node = this.nodes.get(id)
    return node ? CONTAINER_TYPES.has(node.type) : false
  }

  isDescendant(childId: string, ancestorId: string): boolean {
    return this.closest(childId, (node) => node.id === ancestorId) !== undefined
  }

  /** Whether a node is `ancestorId` itself or inside it. */
  isWithin(id: string, ancestorId: string): boolean {
    return id === ancestorId || this.isDescendant(id, ancestorId)
  }

  /**
   * The node itself or its nearest ancestor that matches. The walk visits at most as many nodes
   * as the graph holds, so a parent cycle in bad data cannot hang it.
   */
  closest(id: string, match: (node: SceneNode) => boolean): SceneNode | undefined {
    let current = this.nodes.get(id)
    for (let steps = 0; current && steps < this.nodes.size; steps++) {
      if (match(current)) return current
      current = current.parentId ? this.nodes.get(current.parentId) : undefined
    }
    return undefined
  }

  /**
   * The page a node is on: the node itself for a page, its nearest page ancestor otherwise, and
   * null for the document root or a node on no page.
   */
  pageOf(id: string): string | null {
    return this.closest(id, (node) => node.type === 'CANVAS')?.id ?? null
  }

  clearAbsPosCache(): void {
    this.absPosCache.clear()
  }

  getAbsolutePosition(id: string): Vector {
    const cached = this.absPosCache.get(id)
    if (cached) return cached

    const node = this.getNode(id)
    if (!node) return { x: 0, y: 0 }

    const result = getAbsolutePosition(node, this)
    this.absPosCache.set(id, result)
    return result
  }

  getAbsoluteBounds(id: string): Rect {
    const pos = this.getAbsolutePosition(id)
    const node = this.nodes.get(id)
    return {
      x: pos.x,
      y: pos.y,
      width: node?.width ?? 0,
      height: node?.height ?? 0
    }
  }
  /**
   * An ID no entity uses; `issued` also excludes IDs handed out earlier in the same creation.
   * A generator that returns more taken IDs than the graph holds must be repeating itself, so
   * it counts as exhausted then; a fixed cap would reject a sequence walking past a large import.
   */
  private generateEntityId(issued?: Set<string>): string {
    let limit = Infinity
    for (let attempt = 0; attempt < limit; attempt++) {
      const id = (this.importedIdGenerator ?? this.idGenerator)()
      if (this.isEntityIdTaken(id) || issued?.has(id)) {
        if (limit === Infinity) limit = this.entityIdCount() + (issued?.size ?? 0) + 1
        continue
      }
      issued?.add(id)
      return id
    }
    throw new Error('The ID generator only returned IDs that are in use')
  }
  private entityIdCount(): number {
    let count = this.nodes.size + this.variables.size + this.variableCollections.size
    for (const collection of this.variableCollections.values()) count += collection.modes.length
    return count
  }
  /** Whether a node, variable, collection, or mode has this id. */
  isEntityIdTaken(id: string): boolean {
    if (this.nodes.has(id) || this.variables.has(id) || this.variableCollections.has(id))
      return true
    // Callers replace collection maps and edit `modes` in place (history snapshots, transfer,
    // undo), so an index of mode IDs would go stale; walk them without allocating instead.
    for (const collection of this.variableCollections.values()) {
      for (const mode of collection.modes) if (mode.modeId === id) return true
    }
    return false
  }
  /** Rebuilds the instance and component indexes from the nodes, for callers that replace `nodes` wholesale. */
  reindexInstances(): void {
    this.instanceIndex = new Map()
    this.componentNodeIndex.invalidate()
    for (const node of this.nodes.values()) this.indexIfInstance(node)
  }
  private indexInstance(componentId: string, instanceId: string): void {
    let set = this.instanceIndex.get(componentId)
    if (!set) {
      set = new Set()
      this.instanceIndex.set(componentId, set)
    }
    set.add(instanceId)
  }
  private unindexInstance(componentId: string, instanceId: string): void {
    this.instanceIndex.get(componentId)?.delete(instanceId)
  }
  private reindexInstance(node: SceneNode, indexedBefore: string | null): void {
    const indexedAfter = indexedComponentId(node)
    if (indexedAfter === indexedBefore) {
      return
    }
    if (indexedBefore) {
      this.unindexInstance(indexedBefore, node.id)
    }
    if (indexedAfter) {
      this.indexInstance(indexedAfter, node.id)
    }
  }
  private registerNode(node: SceneNode, parentId: string | null): SceneNode {
    node.parentId = parentId
    this.nodes.set(node.id, node)
    this.announceCreated(node)
    return node
  }
  /** Indexes a node the graph now holds and tells observers and listeners it was created. */
  private announceCreated(node: SceneNode): void {
    if (node.type === 'CONNECTOR') this.connectorIds.add(node.id)
    this.sharedStyleIndex.added(node)
    this.componentNodeIndex.changed(node)
    this.textLinks.changed(node)
    this.tiltedLayers.changed(node)
    for (const observer of this.changeObservers) observer.created(node)
    this.indexIfInstance(node)
    this.emitter.emit('node:created', node)
  }
  private indexIfInstance(node: SceneNode): void {
    if (node.type === 'INSTANCE' && node.componentId) this.indexInstance(node.componentId, node.id)
  }
  /** Whether any layer has a 3D transform that applies, so some are drawn away from their layout. */
  hasTiltedLayers(): boolean {
    return this.tiltedLayers.any()
  }
  /** Publish synchronous graph events only after the supplied mutation succeeds. */
  withBufferedEvents<T>(action: () => T): T {
    return this.emitter.batch(action)
  }

  /**
   * Creates a node under `parentId`. `id` names it instead of the generator, as a copy inside an
   * instance is named by its path (`instances/layer-ids.ts`); it must not be in use.
   */
  createNode(
    type: NodeType,
    parentId: string,
    overrides: Partial<SceneNode> = {},
    id?: string
  ): SceneNode {
    if (id !== undefined && this.nodes.has(id)) throw new Error(`Node id ${id} is in use`)
    const node = createDefaultNode(() => id ?? this.generateEntityId(), type, overrides)
    if (id !== undefined) node.id = id
    Object.assign(
      node,
      strokeLineChanges(node, overrides),
      this.textName(newTextNameChanges(node, overrides), parentId)
    )
    const parent = this.nodes.get(parentId)
    this.willChangeNode(parent)
    if (parent) appendChildId(parent, node.id)
    return this.registerNode(node, parentId)
  }
  /**
   * Creates a node under an id the caller chose, such as one a file or a collaborator gave it. The
   * id must not be in use: a second node under it would leave the first one's parent listing both.
   */
  createNodeWithId(
    id: string,
    type: NodeType,
    parentId: string | null,
    overrides: Partial<SceneNode> = {}
  ): SceneNode {
    if (this.nodes.has(id)) throw new Error(`Node id ${id} is in use`)
    const node = createDefaultNode(() => id, type, overrides)
    // `overrides` may be another node's snapshot, ID included.
    node.id = id
    const parent = parentId ? this.nodes.get(parentId) : undefined
    if (parent && !parent.childIds.includes(id)) {
      this.willChangeNode(parent)
      appendChildId(parent, id)
    }
    return this.registerNode(node, parentId)
  }

  private withScope<T>(scope: GraphScope, fn: () => T): T {
    this.scopeDepths[scope]++
    try {
      return fn()
    } finally {
      this.scopeDepths[scope]--
    }
  }

  runPreviewUpdates(fn: () => void, beforeUpdate?: NodePreviewObserver): void {
    if (beforeUpdate) this.previewObservers.push(beforeUpdate)
    try {
      this.withScope('preview', fn)
    } finally {
      if (beforeUpdate) this.previewObservers.pop()
    }
  }
  preserveSourceMetadataDuring<T>(fn: () => T): T {
    return this.withScope('sourceMetadata', fn)
  }
  get isPreservingSourceMetadata(): boolean {
    return this.scopeDepths.sourceMetadata > 0
  }

  applyImportedStateDuring<T>(fn: () => T, idGenerator?: () => string): T {
    const previousGenerator = this.importedIdGenerator
    this.importedIdGenerator = idGenerator ?? previousGenerator
    try {
      return this.withScope('importedState', () => this.preserveSourceMetadataDuring(fn))
    } finally {
      this.importedIdGenerator = previousGenerator
    }
  }

  get isApplyingImportedState(): boolean {
    return this.scopeDepths.importedState > 0
  }

  /**
   * Lays out what the document already holds: a page as it loads, or again once its fonts
   * arrive. What this writes derives from the document; an edit's own layout is not this.
   */
  applyDerivedLayoutDuring(fn: () => void): void {
    this.withScope('derivedLayout', fn)
  }

  /**
   * Runs `fn` as values a copy takes from its component, such as the bound paints of a layer an
   * instance copies, refreshed for it. Source metadata is preserved, and a save leaves them to the
   * component rather than writing them as edits of the copy.
   */
  applyComponentDerivedDuring(fn: () => void): void {
    this.withScope('componentDerived', () => this.preserveSourceMetadataDuring(fn))
  }

  get isApplyingComponentDerived(): boolean {
    return this.scopeDepths.componentDerived > 0
  }

  get isApplyingDerivedLayout(): boolean {
    return this.scopeDepths.derivedLayout > 0
  }

  /**
   * Runs `fn` as layout. Its updates are published once the outermost layout ends, still as
   * layout, and without values a pass changed and a later pass put back (`LayoutWrites`). Outside
   * derived layout, the positions and sizes it publishes count as edited, so formats save them.
   */
  withLayoutMutations(fn: () => void): void {
    const outermost = this.scopeDepths.layout === 0
    this.scopeDepths.layout++
    if (outermost) this.layoutWrites = new LayoutWrites()
    try {
      fn()
    } finally {
      try {
        if (outermost) this.publishLayoutUpdates()
      } finally {
        this.scopeDepths.layout--
      }
    }
  }

  private publishLayoutUpdates(): void {
    const writes = this.layoutWrites
    this.layoutWrites = null
    if (!writes) return
    for (const [node, changes, edited] of writes.updates((nodeId) => this.nodes.get(nodeId))) {
      markSourceFieldsEdited(node, edited)
      this.emitter.emit('node:updated', node.id, changes)
    }
  }
  get isApplyingLayout(): boolean {
    return this.scopeDepths.layout > 0
  }

  get layoutChangedInputCount(): number {
    return this.layoutWrites?.changedInputCount ?? 0
  }

  updateNodePositionPreview(id: string, x: number, y: number): void {
    this.updateNodePreview(id, { x, y })
  }
  updateNodePreview(id: string, changes: Partial<SceneNode>): void {
    const node = this.nodes.get(id)
    if (node) changes = this.impliedChanges(node, changes)
    const appliedChanges = updateNodePreview(this, id, changes, (node, applied) => {
      this.layoutWrites?.countChangedInputs(node, applied)
      if (applied.transform3d) this.tiltedLayers.changed(node)
      for (const observer of this.changeObservers) observer.previewed?.(node)
      for (const observe of this.previewObservers) observe(node, applied)
    })
    if (appliedChanges) this.emitter.emit('node:previewUpdated', id, appliedChanges)
  }

  /**
   * Writes fields as given. Edits detach the shared styles whose fields they change before
   * they get here (`styleDetachmentChanges`); resolving bindings or loading a file does not.
   */
  updateNode(id: string, changes: Partial<SceneNode>): void {
    if (this.scopeDepths.preview > 0) {
      this.updateNodePreview(id, changes)
      return
    }

    const node = this.nodes.get(id)
    if (!node) return
    this.applyNodeChanges(node, this.impliedChanges(node, omitBy(changes, isUndefined)))
  }

  /** The node of the shared style with this ID, when the document holds one of `type`. */
  getSharedStyleNode(styleId: string, type: SharedStyleType): SceneNode | undefined {
    return this.sharedStyleIndex.styleNode(styleId, type)
  }

  private styleIndexWillChange(node: SceneNode, changes: Partial<SceneNode>): boolean {
    return !this.isApplyingLayout && this.sharedStyleIndex.willChange(node, changes)
  }

  /**
   * `changes` with what they also set: a size from outside layout on a generated frame, strokes
   * and the layer's line fields kept in agreement (`strokeLineChanges`), the layout version a
   * frame drops with its auto layout (`layoutVersionChanges`), and the name of a text layer that
   * follows its text (`textName`).
   */
  private impliedChanges(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
    const sized = this.isApplyingLayout ? changes : withGeneratedFrameSize(node, changes)
    const implied = {
      ...strokeLineChanges(node, sized),
      ...layoutVersionChanges(node, sized),
      ...this.textName(textNameChanges(node, sized), node.parentId)
    }
    return isEmptyObject(implied) ? sized : { ...sized, ...implied }
  }

  /**
   * What a write sets on a text layer's name (`textNameChanges`, `newTextNameChanges`), except while a
   * document loads with names of its own; in an instance, whose layers take their component's
   * names, as Figma's do, even with their text overridden; and in a generated frame, such as a
   * sticky note's body, which keeps its template's name while the frame is named by it.
   */
  private textName(named: Partial<SceneNode>, parentId: string | null): Partial<SceneNode> {
    if (this.isApplyingImportedState || isEmptyObject(named)) return {}
    const copied = (n: SceneNode) => n.type === 'INSTANCE' || isGeneratedFrame(n)
    return parentId && this.closest(parentId, copied) ? {} : named
  }

  /** Replay captured properties without dropping explicit undefined values or absent keys. */
  restoreNodeProperties(
    id: string,
    changes: Partial<SceneNode>,
    absent: readonly (keyof SceneNode)[]
  ): void {
    const node = this.nodes.get(id)
    if (node) this.applyNodeChanges(node, changes, absent)
  }

  private applyNodeChanges(
    node: SceneNode,
    changes: Partial<SceneNode>,
    absent: readonly (keyof SceneNode)[] = []
  ): void {
    const { id } = node
    this.willChangeNode(node)
    // Include removed keys in cache invalidation and update notifications.
    if (absent.length) {
      changes = { ...changes }
      for (const key of absent) Reflect.set(changes, key, undefined)
    }

    // Only clear absPosCache when layout-affecting properties change.
    // Fills, strokes, effects, plugin data changes do NOT affect absolute position.
    const affectsLayout = Object.keys(changes).some((k) => LAYOUT_AFFECTING_KEYS.has(k))
    if (affectsLayout) this.absPosCache.clear()
    const indexedBefore = indexedComponentId(node)
    this.markEdited(node, Object.keys(changes))
    // Cache resets that change the node travel with the change, under the caller's own values,
    // so a layout put-back cannot drop their event.
    if (node.type === 'TEXT') {
      const resets = omitBy(textCacheInvalidationChanges(node, changes), (value, key) =>
        Object.is(node[key], value)
      )
      changes = { ...resets, ...changes }
    }
    if (changes.vectorNetwork) {
      changes = { ...changes, vectorNetwork: normalizeVectorNetwork(changes.vectorNetwork) }
    }
    this.layoutWrites?.record(
      node,
      changes,
      this.scopeDepths.sourceMetadata === 0 && !this.isApplyingDerivedLayout
    )
    const restyled = this.styleIndexWillChange(node, changes)
    Object.assign(node, changes)
    this.followListBindings(node, changes)
    for (const key of absent) Reflect.deleteProperty(node, key)
    this.reindexInstance(node, indexedBefore)
    this.sharedStyleIndex.didChange(node, restyled)
    if (changes.type) this.componentNodeIndex.changed(node)
    if (changes.styleRuns) this.textLinks.changed(node)
    if (changes.transform3d) this.tiltedLayers.changed(node)
    this.publishNodeUpdate(id, changes)
  }

  /** Bindings of paints and effects a write sets follow the lists it wrote. */
  private followListBindings(node: SceneNode, changes: Partial<SceneNode>): void {
    if (changes.fills) removeStaleBindings(node, 'fills', changes)
    if (changes.strokes) removeStaleBindings(node, 'strokes', changes)
    if (changes.effects) removeStaleBindings(node, 'effects', changes)
    // A bound paint written keeps what it was given until its variable's color changes.
    if ((changes.fills || changes.strokes) && !this.isApplyingImportedState)
      Variables.recordWrittenBoundPaints(this, node, changes)
  }

  /** Marks fields an edit changed, unless metadata is being restored or layout is writing them. */
  private markEdited(node: SceneNode, keys: string[]): void {
    if (this.scopeDepths.sourceMetadata === 0 && !this.isApplyingLayout) {
      markSourceFieldsEdited(node, keys)
    }
  }

  /** Publishes an update now, or leaves it to the running layout, which publishes once it ends. */
  private publishNodeUpdate(id: string, changes: Partial<SceneNode>): void {
    if (!this.layoutWrites) this.emitter.emit('node:updated', id, changes)
  }

  reparentNode(nodeId: string, newParentId: string): void {
    const node = this.nodes.get(nodeId)
    if (!node || nodeId === this.rootId) return
    if (this.isDescendant(newParentId, nodeId)) return

    const oldParent = node.parentId ? this.nodes.get(node.parentId) : undefined
    const newParent = this.nodes.get(newParentId)
    if (!newParent) return
    if (node.parentId === newParentId) return

    const oldParentId = node.parentId
    this.willChangeNode(node)
    this.willChangeNode(oldParent)
    this.willChangeNode(newParent)
    this.absPosCache.clear()

    const oldParentWorld = getParentWorldMatrix(oldParent, this)
    const newParentWorld = getParentWorldMatrix(newParent, this)

    if (oldParent) {
      oldParent.childIds = oldParent.childIds.filter((cid) => cid !== nodeId)
    }

    node.parentId = newParentId
    appendChildId(newParent, nodeId)

    const before = pick(node, TRANSFORM_FIELDS)
    let resized: Partial<SceneNode> = {}
    if (isTranslationOnly(oldParentWorld) && isTranslationOnly(newParentWorld)) {
      node.x += oldParentWorld[2] - newParentWorld[2]
      node.y += oldParentWorld[5] - newParentWorld[5]
    } else {
      const world = Matrix.multiply(oldParentWorld, getNodeLocalMatrix(node))
      const changes = reparentedChanges(node, world, newParentWorld)
      if (changes) {
        Object.assign(node, pick(changes, TRANSFORM_FIELDS))
        resized = omit(changes, TRANSFORM_FIELDS)
      }
    }
    if (node.type === 'CONNECTOR') {
      const ends = reparentedEnds(this, node, oldParent, newParent)
      const moved = CONNECTOR_END_FIELDS.filter((field) => !isEqual(node[field], ends[field]))
      Object.assign(node, pick(ends, moved))
      this.markEdited(node, moved)
    }
    // The node keeps its place on the canvas by new coordinates, which a save must write.
    this.markEdited(
      node,
      TRANSFORM_FIELDS.filter((key) => node[key] !== before[key])
    )
    // A new size is an edit like any other: saved outlines and drawn paths follow it.
    if (!isEmptyObject(resized)) this.updateNode(nodeId, resized)

    this.emitter.emit('node:reparented', nodeId, oldParentId, newParentId)
    // Bound paints show their variables in the modes the layer now sits in.
    Variables.refreshMovedBoundPaints(this, nodeId, oldParentId)
  }

  /**
   * Moves a node to `index` among `parentId`'s children, from wherever it was, without changing
   * its own coordinates. An index past the end appends; a move into the node itself or one of
   * its descendants is ignored.
   */
  insertChildAt(childId: string, parentId: string, index: number): void {
    const node = this.nodes.get(childId)
    const newParent = this.nodes.get(parentId)
    if (!node || !newParent || this.isDescendant(parentId, childId)) return
    const previousParentId = node.parentId
    const oldParent = previousParentId ? this.nodes.get(previousParentId) : undefined
    this.willChangeNode(node)
    this.willChangeNode(oldParent)
    this.willChangeNode(newParent)
    if (oldParent) {
      oldParent.childIds = oldParent.childIds.filter((id) => id !== childId)
    }
    newParent.childIds = newParent.childIds.filter((id) => id !== childId)
    const at = Math.min(index, newParent.childIds.length)
    newParent.childIds.splice(at, 0, childId)
    node.parentId = parentId
    this.absPosCache.clear()
    this.emitter.emit('node:reordered', childId, parentId, at, previousParentId)
    if (previousParentId !== parentId)
      Variables.refreshMovedBoundPaints(this, childId, previousParentId)
  }

  deleteNode(id: string): void {
    const node = this.nodes.get(id)
    if (!node || id === this.rootId) return
    this.willChangeNode(node)

    if (node.parentId) {
      const parent = this.nodes.get(node.parentId)
      this.willChangeNode(parent)
      if (parent) {
        parent.childIds = parent.childIds.filter((cid) => cid !== id)
      }
    }

    for (const childId of Array.from(node.childIds)) {
      this.deleteNode(childId)
    }

    if (node.type === 'INSTANCE' && node.componentId) this.unindexInstance(node.componentId, id)
    this.connectorIds.delete(id)
    this.sharedStyleIndex.removed(node)
    this.nodes.delete(id)
    this.emitter.emit('node:deleted', id, node.parentId)
  }

  /**
   * A fresh node id from the graph's generator, for a node about to be created or renamed.
   * `issued` collects the ids handed out before those nodes exist, so none repeats.
   */
  nextNodeId(issued?: Set<string>): string {
    return this.generateEntityId(issued)
  }

  /**
   * Gives nodes new ids, keeping them and their values. Listeners see the old ids deleted and the
   * new ones created, children before parents and parents before children respectively, as a
   * subtree's deletion and creation report them; recorders see each node change before it goes,
   * and then a node created. Children that keep their ids, and connector ends and text links
   * naming a renamed node, follow it as updates, and observers hear the renames. The document
   * root keeps its id, and no two nodes take one id.
   */
  renameNodes(renames: ReadonlyMap<string, string>): void {
    const plan = this.planRenames(renames)
    if (!plan) return
    // The bookkeeping finishes before the batch publishes events, which a listener can fail.
    this.emitter.batch(() => {
      this.removeRenamed(plan)
      this.moveRenamed(plan)
      this.addRenamed(plan)
      Instances.renameKeptOverrides(this, plan.sources)
      Instances.renameRemovedCopies(this, plan.sources)
      for (const observer of this.changeObservers) observer.renamed?.(plan.sources)
    })
  }

  /** What `renameNodes` changes, read before anything changes, or undefined when nothing does. */
  private planRenames(renames: ReadonlyMap<string, string>): RenamePlan | undefined {
    const renamed = [...renames].flatMap(([from, to]) => {
      const node = this.nodes.get(from)
      return node && from !== to ? [{ node, from, to }] : []
    })
    if (renamed.length === 0) return undefined
    const sources = new Map(renamed.map(({ from, to }) => [from, to]))
    const targets = new Set<string>()
    for (const { from, to } of renamed) {
      // `rootId` names the document; a root under another id would leave it naming nothing.
      if (from === this.rootId) throw new Error('The document root keeps its id')
      if (targets.has(to)) throw new Error(`Node id ${to} is given twice`)
      targets.add(to)
      if (this.nodes.has(to) && !sources.has(to)) throw new Error(`Node id ${to} is in use`)
    }
    const renamedNodes = new Set(renamed.map(({ node }) => node))
    // Each child list is mapped once, from the ids it holds now.
    const lists = new Set<SceneNode>()
    // Children that keep their ids move with a renamed parent, which collaboration must hear.
    const movedChildren: SceneNode[] = []
    for (const { node } of renamed) {
      const parent = node.parentId ? this.nodes.get(node.parentId) : undefined
      if (parent) lists.add(parent)
      if (node.childIds.some((id) => sources.has(id))) lists.add(node)
      for (const child of this.getChildren(node.id))
        if (!renamedNodes.has(child)) movedChildren.push(child)
    }
    const depth = (node: SceneNode) => {
      // `closest` visits the node itself first and stops on a parent cycle in bad data.
      let count = -1
      this.closest(node.id, () => {
        count++
        return false
      })
      return count
    }
    const byDepth = renamed
      .map((entry) => ({ ...entry, depth: depth(entry.node) }))
      .toSorted((left, right) => left.depth - right.depth)
    return {
      byDepth,
      sources,
      renamedNodes,
      lists,
      movedChildren,
      followers: [
        ...this.renamedConnectorEnds(sources),
        ...this.renamedInteractions(renamedNodes, sources),
        ...this.textLinks.renamed(sources)
      ]
    }
  }

  /** The connector ends that name a renamed node, and where they point once it is renamed. */
  private renamedConnectorEnds(sources: ReadonlyMap<string, string>): RenamePlan['followers'] {
    return [...this.connectorIds].flatMap((id) => {
      const connector = this.nodes.get(id)
      if (!connector) return []
      const changes: Partial<SceneNode> = {}
      // An end inside an instance names its component's layer until the instance is detached.
      const staysCopy = isInstanceLayerId(sources.get(id) ?? id)
      for (const field of CONNECTOR_END_FIELDS) {
        const end = connector[field]
        const followed = staysCopy ? end : resolvedEnd(this, connector, end)
        const to = followed?.nodeId ? sources.get(followed.nodeId) : undefined
        if (followed && to) changes[field] = { ...followed, nodeId: to }
      }
      return isEmptyObject(changes) ? [] : [{ node: connector, changes }]
    })
  }

  /**
   * The interactions of renamed layers that become layers of their own and go to one another. A
   * link from elsewhere names a component's layer, never the copy an instance shows, so only the
   * renamed layers can hold one that changes.
   */
  private renamedInteractions(
    renamed: ReadonlySet<SceneNode>,
    sources: ReadonlyMap<string, string>
  ): RenamePlan['followers'] {
    return [...renamed].flatMap((node) => {
      if (node.interactions.length === 0) return []
      if (isInstanceLayerId(sources.get(node.id) ?? node.id)) return []
      const interactions = mapInteractionReferences(resolvedInteractions(this, node), {
        target: (id) => sources.get(id) ?? id
      })
      return isEqual(interactions, node.interactions) ? [] : [{ node, changes: { interactions } }]
    })
  }

  /** Reports what a rename changes, and takes the renamed nodes out under their old ids. */
  private removeRenamed({ byDepth, movedChildren, followers }: RenamePlan): void {
    for (const { node } of byDepth) {
      this.willChangeNode(node)
      this.willChangeNode(node.parentId ? this.nodes.get(node.parentId) : undefined)
    }
    for (const child of movedChildren) this.willChangeNode(child)
    for (const { node } of followers) this.willChangeNode(node)
    for (const { node, from } of byDepth.toReversed()) {
      if (node.type === 'INSTANCE' && node.componentId) this.unindexInstance(node.componentId, from)
      this.connectorIds.delete(from)
      this.sharedStyleIndex.removed(node)
      this.emitter.emit('node:deleted', from, node.parentId)
    }
    for (const { from } of byDepth) this.nodes.delete(from)
  }

  /** Puts the renamed nodes under their new ids, and what names them along. */
  private moveRenamed({ byDepth, sources, lists, movedChildren, followers }: RenamePlan): void {
    const rename = (id: string) => sources.get(id) ?? id
    for (const { node, to } of byDepth) {
      node.id = to
      this.nodes.set(to, node)
      node.parentId = node.parentId && rename(node.parentId)
    }
    // Lists are replaced, never edited: an empty one is shared and frozen.
    for (const node of lists) node.childIds = node.childIds.map(rename)
    for (const child of movedChildren) child.parentId = child.parentId && rename(child.parentId)
    for (const { node, changes } of followers) Object.assign(node, changes)
    this.absPosCache.clear()
  }

  /** Reports the renamed nodes created under their new ids, and what followed them updated. */
  private addRenamed({ byDepth, renamedNodes, movedChildren, followers }: RenamePlan): void {
    for (const { node } of byDepth) this.announceCreated(node)
    for (const child of movedChildren)
      this.emitter.emit('node:updated', child.id, { parentId: child.parentId })
    for (const { node, changes } of followers)
      if (!renamedNodes.has(node)) this.emitter.emit('node:updated', node.id, changes)
  }

  hitTest(px: number, py: number, scopeId?: string): SceneNode | null {
    return HitTest.hitTest(this, px, py, scopeId)
  }

  /** `pad`, in canvas units, grows each shape's box, as Figma takes clicks just outside one. */
  hitTestDeep(
    px: number,
    py: number,
    scopeId?: string,
    pad = 0,
    drawn?: DrawnPoint
  ): SceneNode | null {
    return HitTest.hitTestDeep(this, px, py, scopeId, pad, drawn)
  }

  hitTestSelectable(
    px: number,
    py: number,
    scopeId: string,
    selectedIds: ReadonlySet<string>,
    options?: HitTest.SelectableHitOptions
  ): SceneNode | null {
    return HitTest.hitTestSelectable(this, px, py, scopeId, selectedIds, options)
  }

  hitTestOpenContainer(px: number, py: number, scopeId: string): SceneNode | null {
    return HitTest.hitTestOpenContainer(this, px, py, scopeId)
  }

  isOpenContainer(nodeId: string, framesOpen = true): boolean {
    return HitTest.isOpenContainer(this, nodeId, framesOpen)
  }

  isPointInNode(nodeId: string, px: number, py: number): boolean {
    return HitTest.isPointInNode(this, nodeId, px, py)
  }

  hitTestDropTarget(
    px: number,
    py: number,
    excludeIds: ReadonlySet<string>,
    scopeId?: string,
    options?: HitTest.DropTargetOptions
  ): SceneNode | null {
    return HitTest.hitTestDropTarget(this, px, py, excludeIds, scopeId, options)
  }

  /**
   * Clones a layer and everything in it. An instance's copies are named after the new instance;
   * layers cloned out of an instance become layers of their own, and a nested instance among them
   * an instance of its own holding what its owner overrode inside it (`instances/clone-tree.ts`).
   */
  cloneTree(
    sourceId: string,
    parentId: string,
    overrides: Partial<SceneNode> = {}
  ): SceneNode | null {
    const source = this.nodes.get(sourceId)
    if (!source) return null
    const ids = Instances.clonedLayerIds(this, source)
    const clone = this.cloneSubtree(source, parentId, overrides, ids)
    // Copies point at one another, as a paste's do: an instance at a component cloned with it,
    // as Figma's clone does (desktop 126), and its override paths at that component's layers.
    remapCopiedReferences(this, ids)
    // A copy placed in other modes than its source shows its bound paints there, as a move does.
    Variables.refreshMovedBoundPaints(this, clone.id, source.parentId)
    return clone
  }

  private cloneSubtree(
    src: SceneNode,
    parentId: string,
    overrides: Partial<SceneNode>,
    ids: ReadonlyMap<string, string>
  ): SceneNode {
    const props = cloneNodeProps(src, null)
    const cloneId = ids.get(src.id)
    if (cloneId && !Instances.isInstanceLayerId(cloneId)) {
      props.source = Instances.adoptedMissingComponent(this, src) ?? props.source
    }
    // Null out Figma source identifiers so the clone is treated as local.
    if (props.source) props.source = { ...props.source, id: null, orderKey: null }
    // A copy is a new design nobody has reviewed: Figma's duplicate and clone() drop the status.
    props.status = null
    const own = Instances.clonedLayerOverrides(this, src, ids)
    if (own) props.instanceOverrides = own
    const clone = this.createNode(src.type, parentId, { ...props, ...overrides }, ids.get(src.id))
    Variables.copyAppliedBoundPaints(src, clone)
    if (src.status) markSourceFieldsEdited(clone, ['status'])

    for (const child of this.getChildren(src.id)) this.cloneSubtree(child, clone.id, {}, ids)

    return clone
  }

  createInstance(
    componentId: string,
    parentId: string,
    overrides: Partial<SceneNode> = {}
  ): SceneNode | null {
    return Instances.createInstance(this, componentId, parentId, overrides)
  }

  populateInstanceChildren(
    instanceId: string,
    componentId: string,
    mode: NodeCloneMode = 'deep'
  ): void {
    Instances.populateInstanceChildren(this, instanceId, componentId, mode)
  }

  swapInstanceComponent(
    instanceId: string,
    componentId: string,
    options?: Instances.SwapInstanceOptions
  ): void {
    Instances.swapInstanceComponent(this, instanceId, componentId, options)
  }

  syncInstances(componentId: string): void {
    Instances.syncInstances(this, componentId)
  }

  syncInstancesTogether(componentIds: Iterable<string>): void {
    Instances.syncInstancesTogether(this, componentIds)
  }

  syncInstance(instanceId: string): void {
    Instances.syncInstance(this, instanceId)
  }

  /** Turns an instance into a frame of its own layers (`Instances.detachInstance`); returns it. */
  detachInstance(instanceId: string): SceneNode | undefined {
    return Instances.detachInstance(this, instanceId)
  }

  getMainComponent(instanceId: string): SceneNode | undefined {
    return Instances.getMainComponent(this, instanceId)
  }

  getInstances(componentId: string): SceneNode[] {
    return Instances.getInstances(this, componentId)
  }

  /**
   * The descendants of a layer in depth-first order with their depths. Each layer with children is
   * walked once, so a cycle or repeated links in bad data cannot hang it or repeat its subtree.
   */
  flattenTree(parentId?: string, depth = 0): Array<{ node: SceneNode; depth: number }> {
    const id = parentId ?? this.rootId
    const parent = this.nodes.get(id)
    if (!parent) return []
    const result: Array<{ node: SceneNode; depth: number }> = []
    const pending = [{ node: parent, depth, index: 0 }]
    const walked = new Set([parent])
    while (pending.length > 0) {
      const frame = pending.at(-1)
      if (!frame) break
      if (frame.index >= frame.node.childIds.length) {
        pending.pop()
        continue
      }
      const child = this.nodes.get(frame.node.childIds[frame.index++])
      if (!child) continue
      const container = child.childIds.length > 0
      if (container && walked.has(child)) continue
      result.push({ node: child, depth: frame.depth })
      if (container) {
        walked.add(child)
        pending.push({ node: child, depth: frame.depth + 1, index: 0 })
      }
    }
    return result
  }
}
