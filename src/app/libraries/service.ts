import { markRaw, shallowRef } from 'vue'

import {
  bindLibraryRevision,
  materializeLibraryAsset,
  ensureLibraryAssetKeys,
  heldLibraryVersion,
  isLibraryComponentAsset,
  libraryUpdateImpact,
  publishableLibraryAssets,
  libraryIdentityForComponent,
  planOutdatedLibraryInstances,
  planLibraryInstanceUpdates,
  summarizeLibraryUpdate,
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  readSourceLibraryPublication,
  writeSourceLibraryPublication,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type LibraryUpdateImpact,
  type LibraryUpdateSummary,
  type PublishLibraryInput,
  type LibraryAssetChange
} from '@open-pencil/core/library'
import type {
  ComponentCatalog,
  ComponentCatalogInsertInput,
  ComponentCatalogLibraryAsset
} from '@open-pencil/core/tools'
import { appendAll } from '@open-pencil/std/arrays'
import type { LibraryAssetSource } from '@open-pencil/vue/controls/library-assets'

import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import {
  DocumentLibraryAssets,
  libraryHeadings,
  type EnabledLibraryRevision
} from '@/app/libraries/assets'
import type { DocumentCatalogReader } from '@/app/libraries/catalog/document'
import { LocalLibraryCatalog } from '@/app/libraries/catalog/local'
import { LibraryRevisions } from '@/app/libraries/catalog/revisions'
import { RoutedLibraryCatalog, type LibraryCatalogSource } from '@/app/libraries/catalog/routed'
import {
  readLibraryPriority,
  writeLibraryCatalogSource,
  writeLibraryPriority
} from '@/app/libraries/preferences'
import {
  libraryThumbnailRenderer,
  unpublishedLibraryChanges,
  type LibraryPublication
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

export class LibraryService implements ComponentCatalog {
  readonly #catalog: LibraryCatalog
  readonly #routedCatalog: RoutedLibraryCatalog | null
  readonly #summaries = shallowRef<LibrarySummary[]>([])
  /** Which of the listed libraries come from the community gallery. */
  readonly #communityIds = shallowRef<ReadonlySet<string>>(new Set())
  /** Where libraries come from now, kept reactive so labels and toggles follow a switch. */
  readonly #source = shallowRef<LibraryCatalogSource>('local')
  readonly #enabledAssets = shallowRef<EnabledLibraryAsset[]>([])
  readonly #documentAssets = new DocumentLibraryAssets(getActiveEditorStoreOrNull)
  readonly #updates = shallowRef<LibraryUpdateSummary[]>([])
  readonly #watched = new WeakSet<EditorStore>()
  /** Counts reads of a document's libraries, so one finishing after a newer one is dropped. */
  #reads = 0
  readonly #updateImpacts = shallowRef(new Map<string, LibraryUpdateImpact>())
  readonly #revisions = new LibraryRevisions()
  #activeEditor: EditorStore | null = null
  /** Points the catalog at an editor's workspace, when Cloud registered how. */
  #followWorkspace: ((editor: EditorStore, service: LibraryService) => void) | null = null
  /** The catalog one document's own reads go to, when Cloud registered how. */
  #documentCatalog: DocumentCatalogReader | null = null

  constructor(catalog?: LibraryCatalog) {
    if (catalog) {
      this.#catalog = markRaw(catalog)
      this.#routedCatalog = catalog instanceof RoutedLibraryCatalog ? catalog : null
    } else {
      const routed = new RoutedLibraryCatalog(new LocalLibraryCatalog())
      this.#catalog = markRaw(routed)
      this.#routedCatalog = routed
    }
  }

  get catalogSource(): LibraryCatalogSource {
    return this.#source.value
  }

  /** Reads this browser's libraries; `remember` keeps that as the person's choice of source. */
  useLocalCatalog({ remember = true }: { remember?: boolean } = {}): void {
    this.#routedCatalog?.useLocal()
    this.#source.value = this.#routedCatalog?.source ?? 'local'
    if (remember) writeLibraryCatalogSource('local')
  }

  useRemoteCatalog(source: Exclude<LibraryCatalogSource, 'local'>, catalog: LibraryCatalog): void {
    this.#routedCatalog?.useRemote(source, catalog)
    this.#source.value = this.#routedCatalog?.source ?? 'local'
    writeLibraryCatalogSource(source)
  }

  /**
   * Lists the community gallery's libraries beside the chosen source's, to use read-only; Cloud
   * registers the gallery when it starts, so a build without Cloud lists none.
   */
  useCommunityCatalog(catalog: LibraryCatalog | null): void {
    this.#routedCatalog?.useCommunity(catalog && markRaw(catalog))
  }

  get summaries() {
    return this.#summaries
  }

  get communityLibraryIds() {
    return this.#communityIds
  }

  #showSummaries(summaries: LibrarySummary[]): void {
    this.#summaries.value = summaries
    this.#communityIds.value = this.#routedCatalog?.communityLibraryIds ?? new Set()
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

  async listLibraries(): Promise<LibrarySummary[]> {
    this.#showSummaries(await this.#catalog.listLibraries())
    return this.#summaries.value
  }

  /** The components, as `editor` has their libraries enabled; by default the last one read. */
  async listComponents(
    input: Parameters<ComponentCatalog['listComponents']>[0],
    editor: EditorStore | null = this.#activeEditor
  ): Promise<EnabledLibraryAsset[]> {
    const normalizedName = input.name?.trim().toLowerCase()
    const catalog = editor ? this.catalogOf(editor) : this.#catalog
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
    this.#followWorkspace?.(editor, this)
    this.#activeEditor = editor
  }

  /**
   * How tools that bind an editor follow its Cloud workspace's libraries; Cloud registers it when
   * it starts, so a build without Cloud never does.
   */
  followWorkspacesWith(follow: (editor: EditorStore, service: LibraryService) => void): void {
    this.#followWorkspace = follow
  }

  /** How one document's reads find its own workspace's libraries, which Cloud registers. */
  readDocumentsWith(read: DocumentCatalogReader): void {
    this.#documentCatalog = read
  }

  /** The catalog `editor`'s reads go to, whichever document the panels follow meanwhile. */
  catalogOf(editor: EditorStore): LibraryCatalog {
    const routed = this.#routedCatalog
    return (routed && this.#documentCatalog?.(editor, routed)) ?? this.#catalog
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
  async refresh(editor: EditorStore): Promise<boolean> {
    this.#activeEditor = editor
    this.#watch(editor)
    const read = ++this.#reads
    const summaries = await this.#catalog.listLibraries()
    if (read !== this.#reads) return false
    this.#showSummaries(summaries)
    const assets: EnabledLibraryAsset[] = []
    const revisions: EnabledLibraryRevision[] = []
    for (const binding of editor.graph.enabledLibraries.values()) {
      if (!binding.enabled) continue
      const revision = await this.#revisions.readInUse(this.#catalog, binding, summaries)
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
        (await this.#revisions.readKept(this.#catalog, binding))
      if (!current) continue
      const latest = await this.#getRevision(binding.libraryId, latestId)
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
    const latest = await this.#getRevision(identity.libraryId, summary.latestRevisionId)
    await this.#applyOutdated(
      editor,
      latest,
      identity.assetKey,
      new Set([instanceId]),
      `Update ${component.name}`
    )
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    return this.#getRevision(libraryId, revisionId)
  }

  async getUpdateGroups(editor: EditorStore): Promise<LibraryAssetUpdateGroup[]> {
    return collectLibraryUpdateGroups(editor, this.#summaries.value, this.#readRevision)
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
    const latest = await this.#getRevision(libraryId)
    await this.#applyOutdated(editor, latest, assetKey, new Set(instanceIds), label)
  }

  async applyAssetUpdate(editor: EditorStore, libraryId: string, assetKey: string): Promise<void> {
    const summary = this.#summaries.value.find((item) => item.libraryId === libraryId)
    if (!summary) return
    const latest = await this.#getRevision(libraryId, summary.latestRevisionId)
    await this.#applyOutdated(editor, latest, assetKey, undefined, 'Update library asset')
  }

  /** Redraws library definitions in place (see `updateLibraryDefinitionsInPlace`). */
  async #updateInPlace(
    editor: EditorStore,
    libraries: ReadonlyMap<string, ReadonlySet<string> | undefined>,
    label: string
  ): Promise<void> {
    if (await updateLibraryDefinitionsInPlace(editor, libraries, label, this.#readRevision)) {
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

  /**
   * The library the document publishes as, in the catalog chosen now. A newer revision in a Cloud
   * workspace is the document's own, from a publish whose answer was lost; published to another
   * source, it follows the newest revision here, or none yet. Null when the ID belongs to another
   * document, as a copy of the library's file does, which then publishes as a library of its own.
   */
  async reconcilePublication(editor: EditorStore): Promise<LibraryPublication | null> {
    const publication = readSourceLibraryPublication(editor.graph)
    if (!publication) return null
    const state = await this.#routedCatalog?.publicationState(publication.libraryId)
    if (state?.owner === 'other') return null
    // A record without a source predates the field and is taken to be the chosen source's.
    const source = this.catalogSource
    if (publication.catalogSource !== undefined && publication.catalogSource !== source) {
      const revisionId = state
        ? state.revisionId
        : ((await this.#routedCatalog?.latestRevisionId(publication.libraryId)) ?? null)
      return { ...publication, revisionId, catalogSource: source }
    }
    if (
      !state ||
      state.owner === 'none' ||
      !state.revisionId ||
      state.revisionId === publication.revisionId
    )
      return publication
    const current = { ...publication, revisionId: state.revisionId }
    writeSourceLibraryPublication(editor.graph, current)
    return current
  }

  async discoverPublicationChanges(editor: EditorStore): Promise<{
    publication: LibraryPublication | null
    changes: LibraryAssetChange[]
  }> {
    const publication = await this.reconcilePublication(editor)
    if (!publication) return { publication: null, changes: [] }
    if (!publication.revisionId) return { publication, changes: unpublishedLibraryChanges(editor) }
    const previous = await this.#getRevision(publication.libraryId, publication.revisionId)
    const { changes } = await discoverPublishableLibraryChanges(previous, editor.graph)
    return { publication, changes }
  }

  async publishSelected(
    editor: EditorStore,
    input: {
      libraryId: string
      name: string
      description?: string
      selectedAssetKeys: ReadonlySet<string>
    }
  ): Promise<ComponentLibraryRevision> {
    const reconciled = await this.reconcilePublication(editor)
    // Published under another ID, as a copy of a library's file is, the document starts a library.
    const publication = reconciled?.libraryId === input.libraryId ? reconciled : null
    let revision: ComponentLibraryRevision
    if (publication?.revisionId) {
      const previous = await this.#getRevision(publication.libraryId, publication.revisionId)
      revision = await createSelectiveLibraryRevision({
        previous,
        sourceGraph: editor.graph,
        selectedAssetKeys: input.selectedAssetKeys,
        name: input.name,
        description: input.description
      })
      revision = await this.#catalog.publishRevision({
        libraryId: revision.manifest.libraryId,
        name: revision.manifest.name,
        graph: revision.graph,
        assetIds: revision.manifest.assets.map((asset) => asset.sourceId),
        keepLayerIdentities: true,
        previousRevisionId: revision.manifest.previousRevisionId,
        description: revision.manifest.description,
        publishedAt: revision.manifest.publishedAt,
        renderThumbnail: libraryThumbnailRenderer(editor)
      })
    } else {
      revision = await this.publish({
        libraryId: input.libraryId,
        name: input.name,
        graph: editor.graph,
        description: input.description,
        assetIds: publishableLibraryAssets(editor.graph)
          .filter((asset) => input.selectedAssetKeys.has(asset.key))
          .map((asset) => asset.sourceId),
        renderThumbnail: libraryThumbnailRenderer(editor)
      })
    }
    writeSourceLibraryPublication(editor.graph, {
      libraryId: revision.manifest.libraryId,
      revisionId: revision.manifest.revisionId,
      name: revision.manifest.name,
      catalogSource: this.catalogSource
    })
    this.#revisions.keep(revision)
    this.#showSummaries(await this.#catalog.listLibraries())
    return revision
  }

  async publish(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    ensureLibraryAssetKeys(input.graph, input.assetIds)
    const revision = await this.#catalog.publishRevision(input)
    this.#revisions.keep(revision)
    this.#showSummaries(await this.#catalog.listLibraries())
    return revision
  }

  async enable(editor: EditorStore, libraryId: string, revisionId?: string): Promise<void> {
    const revision = await this.#getRevision(libraryId, revisionId)
    editor.updateEnabledLibraries(() => bindLibraryRevision(editor.graph, revision))
    await this.refresh(editor)
  }

  async disable(editor: EditorStore, libraryId: string): Promise<void> {
    editor.updateEnabledLibraries((bindings) => {
      const binding = bindings.get(libraryId)
      if (binding) bindings.set(libraryId, { ...binding, enabled: false })
    })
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
    return editor.updateEnabledLibraries(() =>
      materializeLibraryAsset(editor.graph, revision, assetKey)
    )
  }

  #getRevision(libraryId: string, revisionId?: string, catalog = this.#catalog) {
    return this.#revisions.read(catalog, libraryId, revisionId)
  }

  /** `#getRevision` bound to this service, for the update modules that read revisions. */
  readonly #readRevision: LibraryRevisionReader = (libraryId, revisionId) =>
    this.#getRevision(libraryId, revisionId)
}

let service: LibraryService | undefined

export function useLibraryService(): LibraryService {
  service ??= new LibraryService()
  return service
}
