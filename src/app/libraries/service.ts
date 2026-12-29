import { markRaw, shallowRef } from 'vue'

import { fittedLayerRenderer, renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import {
  bindLibraryRevision,
  materializeLibraryAsset,
  heldLibraryVersion,
  isLibraryComponentAsset,
  LIBRARY_THUMBNAIL_SIZE,
  libraryUpdateImpact,
  libraryIdentityForComponent,
  planOutdatedLibraryInstances,
  planLibraryInstanceUpdates,
  summarizeLibraryUpdate,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type LibraryUpdateImpact,
  type LibraryUpdateSummary,
  type LibraryThumbnailRenderer
} from '@open-pencil/core/library'
import type {
  ComponentCatalog,
  ComponentCatalogInsertInput,
  ComponentCatalogLibraryAsset
} from '@open-pencil/core/tools'
import type {
  LibraryLocation,
  SceneGraph,
  SourceLibraryPublication
} from '@open-pencil/scene-graph'
import { appendAll } from '@open-pencil/std/arrays'
import type { LibraryAssetSource } from '@open-pencil/vue/controls/library-assets'

import { getActiveEditorStoreOrNull, ownEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import {
  DocumentLibraryAssets,
  libraryHeadings,
  type EnabledLibraryRevision
} from '@/app/libraries/assets'
import { changeLibraryBindings } from '@/app/libraries/bindings'
import { LibraryRevisionCache } from '@/app/libraries/catalog/cache'
import { DocumentLibraryCatalog, type LibraryProblem } from '@/app/libraries/catalog/document'
import { LibraryRevisions } from '@/app/libraries/catalog/revisions'
import { LibraryPlaces } from '@/app/libraries/places'
import { usesLibraryFiles } from '@/app/libraries/places/files'
import { readLibraryPriority, writeLibraryPriority } from '@/app/libraries/preferences'
import {
  discoverPublicationChanges,
  publishDocumentLibrary,
  reconcilePublication,
  type PublicationTarget,
  type PublishSelectedInput
} from '@/app/libraries/publish/document'
import {
  applyLibraryInstancePlans,
  updateLibraryDefinitionsInPlace
} from '@/app/libraries/updates/apply'
import {
  collectLibraryUpdateGroups,
  type LibraryAssetUpdateGroup,
  type LibraryRevisionReader
} from '@/app/libraries/updates/groups'

export type EnabledLibraryAsset = ComponentCatalogLibraryAsset

/** Draws published components with the editor's canvas renderer, once it has one. */
function libraryThumbnailRenderer(editor: EditorStore): LibraryThumbnailRenderer | undefined {
  const { renderer } = editor
  if (!renderer) return undefined
  return fittedLayerRenderer(
    (graph, pageId, nodeIds, { scale }) =>
      renderNodesToImage(renderer.ck, renderer, graph, pageId, nodeIds, { scale, format: 'PNG' }),
    LIBRARY_THUMBNAIL_SIZE
  )
}

export class LibraryService implements ComponentCatalog {
  /** Where documents find libraries; Cloud registers its workspaces and gallery here. */
  readonly places = new LibraryPlaces()
  /** One catalog for every document, as a test supplies; each document has its own otherwise. */
  readonly #fixed: LibraryCatalog | null
  readonly #cache: LibraryRevisionCache
  /** By graph: the active store may stand in for a tab's, and both are one document. */
  readonly #catalogs = new WeakMap<SceneGraph, DocumentLibraryCatalog>()
  readonly #summaries = shallowRef<LibrarySummary[]>([])
  /** Which of the listed libraries come from the community gallery. */
  readonly #communityIds = shallowRef<ReadonlySet<string>>(new Set())
  /** The libraries a document uses that could not be read when it was last listed, and why. */
  readonly #unreachable = shallowRef<{
    editor: EditorStore | null
    problems: ReadonlyMap<string, LibraryProblem>
  }>({ editor: null, problems: new Map() })
  readonly #enabledAssets = shallowRef<EnabledLibraryAsset[]>([])
  readonly #documentAssets = new DocumentLibraryAssets(getActiveEditorStoreOrNull)
  readonly #updates = shallowRef<LibraryUpdateSummary[]>([])
  readonly #watched = new WeakSet<EditorStore>()
  /** Counts reads of a document's libraries, so one finishing after a newer one is dropped. */
  #reads = 0
  readonly #updateImpacts = shallowRef(new Map<string, LibraryUpdateImpact>())
  readonly #revisions = new LibraryRevisions()
  #activeEditor: EditorStore | null = null

  constructor(catalog?: LibraryCatalog, cache = new LibraryRevisionCache()) {
    this.#fixed = catalog ? markRaw(catalog) : null
    this.#cache = cache
  }

  get summaries() {
    return this.#summaries
  }

  get communityLibraryIds() {
    return this.#communityIds
  }

  get unreachableLibraries() {
    return this.#unreachable
  }

  #showSummaries(summaries: LibrarySummary[], catalog: LibraryCatalog): void {
    this.#summaries.value = summaries
    if (!(catalog instanceof DocumentLibraryCatalog)) return
    this.#communityIds.value = new Set(
      summaries
        .map((summary) => summary.libraryId)
        .filter((libraryId) => catalog.locationOf(libraryId)?.kind === 'community')
    )
    this.#unreachable.value = { editor: catalog.editor, problems: catalog.unreachable }
  }

  get enabledAssets() {
    return this.#enabledAssets
  }

  get updates() {
    return this.#updates
  }

  get updateImpacts() {
    return this.#updateImpacts
  }

  /** The catalog of the document the panels follow; none before any document is bound. */
  #shownCatalog(): LibraryCatalog | null {
    return this.#activeEditor ? this.catalogOf(this.#activeEditor) : this.#fixed
  }

  /**
   * Lists the libraries of the document the panels follow. A listing that finishes after the panels
   * moved to another document, or after a read began, leaves what they show and answers on its own.
   */
  async listLibraries(): Promise<LibrarySummary[]> {
    const catalog = this.#shownCatalog()
    if (!catalog) return []
    const reads = this.#reads
    const summaries = await catalog.listLibraries()
    if (reads !== this.#reads || catalog !== this.#shownCatalog()) return summaries
    this.#showSummaries(summaries, catalog)
    return summaries
  }

  /** The components, as `editor` has their libraries enabled; by default the last one read. */
  async listComponents(
    input: Parameters<ComponentCatalog['listComponents']>[0],
    editor: EditorStore | null = this.#activeEditor
  ): Promise<EnabledLibraryAsset[]> {
    const normalizedName = input.name?.trim().toLowerCase()
    const catalog = editor ? this.catalogOf(editor) : this.#fixed
    if (!catalog) return []
    const libraries = await catalog.listLibraries()
    const assets: EnabledLibraryAsset[] = []
    for (const summary of libraries) {
      if (input.libraryId && input.libraryId !== summary.libraryId) continue
      const revision = await this.#getRevision(summary.libraryId, summary.latestRevisionId, catalog)
      const binding = editor?.graph.enabledLibraries.get(summary.libraryId)
      if (input.enabledOnly && !binding?.enabled) continue
      appendAll(
        assets,
        revision.manifest.assets
          .filter(isLibraryComponentAsset)
          .filter((asset) => !normalizedName || asset.name.toLowerCase().includes(normalizedName))
          .map((asset) => ({
            libraryId: summary.libraryId,
            libraryName: summary.name,
            revisionId: revision.manifest.revisionId,
            asset,
            enabled: binding?.enabled ?? false,
            priority: readLibraryPriority(summary.libraryId)
          }))
      )
    }
    return assets.sort((left, right) => right.priority - left.priority)
  }

  setPriority(libraryId: string, priority: number): void {
    writeLibraryPriority(libraryId, priority)
  }

  /** The styles and variables of the active document's libraries, as its pickers offer them. */
  get assetSource(): LibraryAssetSource {
    return this.#documentAssets.source
  }

  bindEditor(editor: EditorStore): void {
    this.#activeEditor = editor
  }

  /** The catalog `editor`'s reads go to, whichever document the panels follow meanwhile. */
  catalogOf(editor: EditorStore): LibraryCatalog {
    if (this.#fixed) return this.#fixed
    let catalog = this.#catalogs.get(editor.graph)
    if (!catalog) {
      const own = ownEditorStore(editor)
      catalog = markRaw(new DocumentLibraryCatalog(own, this.places, this.#cache))
      this.#catalogs.set(editor.graph, catalog)
    }
    return catalog
  }

  /** Where `editor`'s document finds `libraryId`, where its catalog knows. */
  locationOf(editor: EditorStore, libraryId: string): LibraryLocation | undefined {
    const catalog = this.catalogOf(editor)
    return catalog instanceof DocumentLibraryCatalog ? catalog.locationOf(libraryId) : undefined
  }

  async insertComponent(
    input: ComponentCatalogInsertInput,
    editor: EditorStore | null = this.#activeEditor
  ): Promise<{ id: string; componentId: string }> {
    if (!editor) throw new Error('No active editor is bound to the library catalog')
    const revisionId =
      input.revisionId ?? editor.graph.enabledLibraries.get(input.libraryId)?.revisionId
    if (!revisionId) throw new Error(`Library is not enabled: ${input.libraryId}`)
    const materialized = await this.materialize(editor, input.libraryId, revisionId, input.assetKey)
    let componentId = materialized.componentId
    if (input.variantValues && materialized.componentSetId) {
      const match = editor.findVariantByValues(materialized.componentSetId, input.variantValues)
      if (match) componentId = match.id
    }
    const parentId = input.parentId ?? editor.state.currentPageId
    const id = editor.createInstanceFromComponent(componentId, input.x, input.y, parentId)
    if (!id) throw new Error(`Failed to insert library component: ${input.assetKey}`)
    editor.requestRender()
    return { id, componentId }
  }

  /**
   * Reads `editor`'s libraries and their updates. Whether this read is the one the service shows:
   * false when a later read, of this document or another, started before it finished.
   */
  async refresh(asked: EditorStore): Promise<boolean> {
    const editor = ownEditorStore(asked)
    this.#activeEditor = editor
    this.#watch(editor)
    const read = ++this.#reads
    const catalog = this.catalogOf(editor)
    const summaries = await catalog.listLibraries()
    if (read !== this.#reads) return false
    this.#showSummaries(summaries, catalog)
    const assets: EnabledLibraryAsset[] = []
    const revisions: EnabledLibraryRevision[] = []
    for (const binding of editor.graph.enabledLibraries.values()) {
      if (!binding.enabled) continue
      const revision = await this.#revisions.readInUse(catalog, binding, summaries)
      // The document still draws from the copies it holds of a library it can't read.
      if (!revision) continue
      const { libraryId, revisionId: boundRevisionId } = binding
      revisions.push({ libraryId, revision, boundRevisionId })
      appendAll(
        assets,
        revision.manifest.assets.filter(isLibraryComponentAsset).map((asset) => ({
          libraryId: binding.libraryId,
          libraryName: revision.manifest.name,
          revisionId: revision.manifest.revisionId,
          asset,
          enabled: true,
          priority: readLibraryPriority(binding.libraryId)
        }))
      )
    }
    if (read !== this.#reads) return false
    const headings = libraryHeadings(revisions)
    this.#enabledAssets.value = assets.map((asset) => ({
      ...asset,
      libraryName: headings.get(asset.libraryId) ?? asset.libraryName
    }))
    this.#documentAssets.remember(editor, revisions)
    return this.refreshUpdates(editor)
  }

  /**
   * Keeps what the service holds of `editor`'s libraries current when they change outside it, as
   * undo and redo of an update change them; an insert would otherwise take the revision undone.
   * The service shows one document, so a tab in the background does not replace it.
   */
  #watch(editor: EditorStore): void {
    if (this.#watched.has(editor)) return
    this.#watched.add(editor)
    editor.onEditorEvent('document:libraries-changed', () => {
      if (editor !== getActiveEditorStoreOrNull()) return
      // A read that fails here is reported by the next one the manager makes.
      this.refresh(editor).catch(() => undefined)
    })
  }

  /** Reads `editor`'s library updates; whether this read is the one the service shows. */
  async refreshUpdates(editor: EditorStore): Promise<boolean> {
    const read = ++this.#reads
    const catalog = this.catalogOf(editor)
    const summariesById = new Map(
      this.#summaries.value.map((summary) => [summary.libraryId, summary])
    )
    const updates: LibraryUpdateSummary[] = []
    const impacts = new Map<string, LibraryUpdateImpact>()
    for (const binding of editor.graph.enabledLibraries.values()) {
      if (!binding.enabled) continue
      const latestId = summariesById.get(binding.libraryId)?.latestRevisionId
      if (!latestId || latestId === binding.revisionId) continue
      // The version in use is read back only for a document that keeps none of its assets; one
      // that can't be read leaves nothing to compare, and the library is offered no update.
      const current =
        heldLibraryVersion(editor.graph, binding) ??
        (await this.#revisions.readKept(catalog, binding))
      if (!current) continue
      const latest = await this.#getRevision(binding.libraryId, latestId, catalog)
      const summary = summarizeLibraryUpdate(current, latest)
      if (summary) {
        updates.push(summary)
        const commonAssets = latest.manifest.assets.filter((asset) =>
          current.manifest.assets.some((previous) => previous.key === asset.key)
        )
        const plans = planLibraryInstanceUpdates(
          editor.graph,
          binding.libraryId,
          binding.revisionId,
          latestId,
          commonAssets
        )
        impacts.set(binding.libraryId, libraryUpdateImpact(plans))
      }
    }
    if (read !== this.#reads) return false
    this.#updates.value = updates
    this.#updateImpacts.value = impacts
    return true
  }

  async applyUpdate(editor: EditorStore, libraryId: string): Promise<void> {
    if (!this.#updates.value.some((update) => update.libraryId === libraryId)) return
    await this.#updateInPlace(editor, new Map([[libraryId, undefined]]), 'Update library')
  }

  async applyInstanceUpdate(editor: EditorStore, instanceId: string): Promise<void> {
    const instance = editor.graph.getNode(instanceId)
    const component =
      instance?.type === 'INSTANCE' && instance.componentId
        ? editor.graph.getNode(instance.componentId)
        : null
    const identity = component ? libraryIdentityForComponent(editor.graph, component.id) : null
    if (!component || !identity) return
    const summary = this.#summaries.value.find((item) => item.libraryId === identity.libraryId)
    if (!summary || summary.latestRevisionId === identity.revisionId) return
    const latest = await this.#getRevision(
      identity.libraryId,
      summary.latestRevisionId,
      this.catalogOf(editor)
    )
    await this.#applyOutdated(
      editor,
      latest,
      identity.assetKey,
      new Set([instanceId]),
      `Update ${component.name}`
    )
  }

  /**
   * A version of a library, read where `editor`'s document finds it; without `editor`, where the
   * last document bound to the service does, which a tool reading another document can move.
   */
  async getRevision(
    libraryId: string,
    revisionId?: string,
    editor?: EditorStore
  ): Promise<ComponentLibraryRevision> {
    return this.#getRevision(libraryId, revisionId, editor ? this.catalogOf(editor) : undefined)
  }

  async getUpdateGroups(editor: EditorStore): Promise<LibraryAssetUpdateGroup[]> {
    return collectLibraryUpdateGroups(editor, this.#summaries.value, this.#readerFor(editor))
  }

  async applyAllUpdates(editor: EditorStore): Promise<void> {
    const libraries = this.#updates.value.map((update) => [update.libraryId, undefined] as const)
    await this.#updateInPlace(editor, new Map(libraries), 'Update all library assets')
  }

  /**
   * Updates the assets of `groups`, and every asset of `libraries`, such as a library whose
   * update changes only the styles and variables the document holds, as one undoable step.
   */
  async applyUpdateGroups(
    editor: EditorStore,
    groups: LibraryAssetUpdateGroup[],
    label = 'Update library assets',
    libraries: readonly string[] = []
  ): Promise<void> {
    // A group holds every instance of its asset, so its definitions are redrawn in place.
    const assetKeys = new Map<string, Set<string> | undefined>()
    for (const group of groups) {
      const keys = assetKeys.get(group.libraryId) ?? new Set<string>()
      assetKeys.set(group.libraryId, keys.add(group.assetKey))
    }
    for (const libraryId of libraries) assetKeys.set(libraryId, undefined)
    await this.#updateInPlace(editor, assetKeys, label)
  }

  async applyInstanceIdsUpdate(
    editor: EditorStore,
    libraryId: string,
    assetKey: string,
    instanceIds: string[],
    label = 'Update library instances'
  ): Promise<void> {
    const latest = await this.#getRevision(libraryId, undefined, this.catalogOf(editor))
    await this.#applyOutdated(editor, latest, assetKey, new Set(instanceIds), label)
  }

  async applyAssetUpdate(editor: EditorStore, libraryId: string, assetKey: string): Promise<void> {
    const summary = this.#summaries.value.find((item) => item.libraryId === libraryId)
    if (!summary) return
    const latest = await this.#getRevision(
      libraryId,
      summary.latestRevisionId,
      this.catalogOf(editor)
    )
    await this.#applyOutdated(editor, latest, assetKey, undefined, 'Update library asset')
  }

  /** Redraws library definitions in place (see `updateLibraryDefinitionsInPlace`). */
  async #updateInPlace(
    editor: EditorStore,
    libraries: ReadonlyMap<string, ReadonlySet<string> | undefined>,
    label: string
  ): Promise<void> {
    const read = this.#readerFor(editor)
    if (await updateLibraryDefinitionsInPlace(editor, libraries, label, read)) {
      await this.refresh(editor)
    }
  }

  /**
   * Copies `assetKey` from `latest` into the document and swaps its outdated instances, or only
   * `instanceIds` among them, to it as one undoable step.
   */
  async #applyOutdated(
    editor: EditorStore,
    latest: ComponentLibraryRevision,
    assetKey: string,
    instanceIds: ReadonlySet<string> | undefined,
    label: string
  ): Promise<void> {
    this.#materializeAsset(editor, latest, assetKey)
    const plans = planOutdatedLibraryInstances(
      editor.graph,
      latest,
      new Set([assetKey]),
      instanceIds
    )
    if (plans.length === 0) return
    applyLibraryInstancePlans(editor, plans, label)
    await this.refresh(editor)
  }

  /** Where `editor`'s publication goes besides the document: its workspace, or a test's catalog. */
  #publicationTarget(editor: EditorStore): PublicationTarget | null {
    return this.places.workspaceOf(editor)?.catalog ?? this.#fixed
  }

  /** The library the document is published as (`reconcilePublication`). */
  reconcilePublication(editor: EditorStore): Promise<SourceLibraryPublication | null> {
    return reconcilePublication(editor, this.#publicationTarget(editor))
  }

  discoverPublicationChanges(editor: EditorStore) {
    return discoverPublicationChanges(editor, this.#publicationTarget(editor))
  }

  async publishSelected(
    editor: EditorStore,
    input: Omit<PublishSelectedInput, 'renderThumbnail'>
  ): Promise<ComponentLibraryRevision> {
    const revision = await publishDocumentLibrary(editor, this.#publicationTarget(editor), {
      ...input,
      renderThumbnail: libraryThumbnailRenderer(editor)
    })
    this.#revisions.keep(revision)
    await this.listLibraries()
    return revision
  }

  async enable(asked: EditorStore, libraryId: string, revisionId?: string): Promise<void> {
    // The document itself, which turning on stays with though another tab comes to the front.
    const editor = ownEditorStore(asked)
    const revision = await this.#getRevision(libraryId, revisionId, this.catalogOf(editor))
    await this.enableRevision(editor, revision, () => this.locationOf(editor, libraryId))
  }

  /**
   * Turns on `revision` for `editor`, found where `place` says: a library file the person picked
   * is the one the document uses, though another file this computer knows publishes the same
   * library. `place` is asked again when the library is bound, as a file named from the
   * document's folder is named anew once the document is saved elsewhere meanwhile.
   */
  async enableRevision(
    asked: EditorStore,
    revision: ComponentLibraryRevision,
    place: () => LibraryLocation | undefined
  ): Promise<void> {
    const editor = ownEditorStore(asked)
    this.#revisions.keep(revision)
    // Kept on this computer too, as a version read through the document's catalog is.
    const catalog = this.catalogOf(editor)
    const found = place()
    if (found && catalog instanceof DocumentLibraryCatalog) {
      await catalog.keepLatest(revision, found)
    }
    const location = place()
    // A library file is no place for a document saved to a bucket or a workspace meanwhile.
    if (location?.kind === 'file' && !usesLibraryFiles(editor)) return
    changeLibraryBindings(editor, () => bindLibraryRevision(editor.graph, revision, location))
    await this.#refreshIfShown(editor)
  }

  async disable(asked: EditorStore, libraryId: string): Promise<void> {
    const editor = ownEditorStore(asked)
    changeLibraryBindings(editor, (bindings) => {
      const binding = bindings.get(libraryId)
      if (binding) bindings.set(libraryId, { ...binding, enabled: false })
    })
    await this.#refreshIfShown(editor)
  }

  /**
   * Reads `editor`'s libraries again where the panels show its document, or none yet; a document
   * gone to the back meanwhile is read when its tab comes to the front, and leaves the one shown.
   */
  async #refreshIfShown(editor: EditorStore): Promise<void> {
    if (this.#activeEditor && this.#activeEditor.graph !== editor.graph) return
    await this.refresh(editor)
  }

  async materialize(editor: EditorStore, libraryId: string, revisionId: string, assetKey: string) {
    const revision = await this.#getRevision(libraryId, revisionId, this.catalogOf(editor))
    const result = this.#materializeAsset(editor, revision, assetKey)
    editor.requestRender()
    return result
  }

  /** Copies a library asset into the document, which enables its library, and announces that. */
  #materializeAsset(editor: EditorStore, revision: ComponentLibraryRevision, assetKey: string) {
    const { libraryId } = revision.manifest
    // A library first used by inserting from it keeps where the document found it.
    const location =
      editor.graph.enabledLibraries.get(libraryId)?.location ?? this.locationOf(editor, libraryId)
    return editor.updateEnabledLibraries(() => {
      const materialized = materializeLibraryAsset(editor.graph, revision, assetKey)
      if (location) bindLibraryRevision(editor.graph, revision, location)
      return materialized
    })
  }

  #getRevision(libraryId: string, revisionId?: string, catalog = this.#shownCatalog()) {
    if (!catalog) return Promise.reject(new Error('No document is bound to the libraries'))
    return this.#revisions.read(catalog, libraryId, revisionId)
  }

  /**
   * `#getRevision` bound to `editor`'s catalog, for the update modules that read revisions: an
   * update reads from the document it updates, whichever document another refresh shows meanwhile.
   */
  #readerFor(editor: EditorStore): LibraryRevisionReader {
    const catalog = this.catalogOf(editor)
    return (libraryId, revisionId) => this.#getRevision(libraryId, revisionId, catalog)
  }
}

let service: LibraryService | undefined

export function useLibraryService(): LibraryService {
  service ??= new LibraryService()
  return service
}
