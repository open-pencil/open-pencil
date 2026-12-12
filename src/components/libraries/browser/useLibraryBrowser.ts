import { computed, onScopeDispose, ref, shallowReactive, shallowRef, watch } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { getPageColor } from '@open-pencil/core/figma-api'
import {
  createComponentPreview,
  showPreviewVariant,
  isLibraryComponentAsset,
  type ComponentLibraryRevision,
  type ComponentPreview
} from '@open-pencil/core/library'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToCSS } from '@open-pencil/scene-graph/color'
import { defaultVariant } from '@open-pencil/scene-graph/components'
import { instanceSlotFrames, ownsSlotContent, slotPropertyId } from '@open-pencil/scene-graph/slots'
import { errorMessage } from '@open-pencil/std/errors'
import { useLocale } from '@open-pencil/vue/i18n'

import { loadFont } from '@/app/editor/fonts'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import {
  closeLibraryBrowser,
  componentTree,
  fileComponents,
  instancePlacement,
  libraryBrowserRequest,
  variantMatrix,
  type LibraryService
} from '@/app/libraries'
import { toast } from '@/app/shell/ui'
import { useHeldContent } from '@/components/ui/overlay/held'

export type LibraryBrowserStage = 'playground' | 'variants'

/** A library the browser lists: one this file uses, or the one it was opened on. */
interface BrowsedLibrary {
  id: string
  name: string
  revisionId: string | null
  count: number | null
}

/** The components the browser shows: this file's, or a library revision's. */
interface BrowsedSource {
  libraryId: string | null
  graph: SceneGraph
  components: SceneNode[]
  revision: ComponentLibraryRevision | null
}

/** The selected component, tried out on a private editor so the document never changes. */
export interface LibraryPlayground {
  key: number
  editor: Editor
  preview: ComponentPreview
  /** The selected component or set, in the source's graph. */
  root: SceneNode
  /** Where the component comes from, kept with it so an insert finishes against that source. */
  source: BrowsedSource
}

/**
 * The components of the instances in each slot `instance` fills itself, by slot property; other
 * layers in a slot have no component to bring along.
 */
function slotContent(graph: SceneGraph, instance: SceneNode): Map<string, string[]> {
  const content = new Map<string, string[]>()
  for (const frame of instanceSlotFrames(graph, instance)) {
    const propertyId = slotPropertyId(frame)
    if (!propertyId || !ownsSlotContent(graph, frame, propertyId)) continue
    content.set(
      propertyId,
      graph
        .getChildren(frame.id)
        .flatMap((child) =>
          child.type === 'INSTANCE' && child.componentId ? [child.componentId] : []
        )
    )
  }
  return content
}

/** Fills the slots of `instanceId` with instances of the components `content` lists for each. */
function fillSlots(
  target: Pick<Editor, 'graph' | 'clearSlot' | 'addInstanceToSlot'>,
  instanceId: string,
  content: ReadonlyMap<string, readonly string[]>
) {
  const instance = target.graph.getNode(instanceId)
  if (!instance) return
  for (const frame of instanceSlotFrames(target.graph, instance)) {
    const componentIds = content.get(slotPropertyId(frame) ?? '')
    if (!componentIds) continue
    target.clearSlot(frame.id)
    for (const componentId of componentIds) target.addInstanceToSlot(frame.id, componentId)
  }
}

export function useLibraryBrowser(editor: EditorStore, service: LibraryService) {
  const { locale } = useLocale()
  // Closing clears the request; the dialog keeps showing it while it animates closed.
  const request = useHeldContent(libraryBrowserRequest)
  const open = computed({
    get: () => libraryBrowserRequest.value !== null,
    set: (value) => {
      if (!value) closeLibraryBrowser()
    }
  })
  const libraryId = ref<string | null>(null)
  const query = ref('')
  const stage = ref<LibraryBrowserStage>('playground')
  const revision = shallowRef<{ libraryId: string; revision: ComponentLibraryRevision } | null>(
    null
  )
  const loading = ref(false)
  const selectedId = ref<string | null>(null)
  const playground = shallowRef<LibraryPlayground | null>(null)
  const inserting = ref(false)
  let playgroundKey = 0
  let loadRequest = 0
  const operationFailed = (cause: unknown) =>
    notificationMessages.get().operationFailed({ error: errorMessage(cause) })

  const fileComponentList = computed(() => {
    void editor.state.sceneVersion
    return fileComponents(editor.graph)
  })

  const libraries = computed<BrowsedLibrary[]>(() => {
    const listed = new Map<string, BrowsedLibrary>()
    for (const { libraryId: id, libraryName, revisionId } of service.enabledAssets.value) {
      const entry = listed.get(id) ?? { id, name: libraryName, revisionId, count: 0 }
      entry.count = (entry.count ?? 0) + 1
      listed.set(id, entry)
    }
    const requested = request.value?.libraryId
    if (requested && !listed.has(requested)) {
      const summary = service.summaries.value.find((item) => item.libraryId === requested)
      if (summary)
        listed.set(requested, { id: requested, name: summary.name, revisionId: null, count: null })
    }
    return [...listed.values()].sort((a, b) => a.name.localeCompare(b.name, locale.value))
  })

  const source = computed<BrowsedSource | null>(() => {
    if (libraryId.value === null)
      return {
        libraryId: null,
        graph: editor.graph,
        components: fileComponentList.value,
        revision: null
      }
    const loaded = revision.value
    if (loaded?.libraryId !== libraryId.value) return null
    const { graph, manifest } = loaded.revision
    const components = manifest.assets
      .filter(isLibraryComponentAsset)
      .flatMap((asset) => graph.getNode(asset.sourceId) ?? [])
    return { libraryId: loaded.libraryId, graph, components, revision: loaded.revision }
  })

  const tree = computed(() =>
    source.value
      ? componentTree(source.value.graph, source.value.components, query.value, locale.value)
      : []
  )
  const firstComponentId = computed(
    () =>
      tree.value.at(0)?.groups.at(0)?.items.at(0)?.node.id ??
      source.value?.components.at(0)?.id ??
      null
  )

  async function loadLibrary(id: string) {
    const current = ++loadRequest
    loading.value = true
    try {
      const revisionId = libraries.value.find((item) => item.id === id)?.revisionId ?? undefined
      const next = await service.getRevision(id, revisionId)
      if (current === loadRequest) revision.value = { libraryId: id, revision: next }
    } catch (cause) {
      if (current === loadRequest) toast.error(operationFailed(cause))
    } finally {
      if (current === loadRequest) loading.value = false
    }
  }

  function selectLibrary(id: string | null) {
    if (libraryId.value === id) return
    libraryId.value = id
    selectedId.value = null
    if (id !== null && revision.value?.libraryId !== id) void loadLibrary(id)
  }

  function disposePlayground() {
    playground.value?.editor.dispose()
    playground.value = null
  }

  /** The instance's values, so the playground starts as the instance it was opened from. */
  function applyInstanceValues(
    next: LibraryPlayground,
    instanceId: string,
    slots: ReadonlyMap<string, readonly string[]>
  ) {
    fillSlots(next.editor, next.preview.instanceId, slots)
    for (const definition of editor.getInstanceComponentPropertyDefinitions(instanceId)) {
      // Slots are filled above, and the playground already shows the instance's own variant.
      if (definition.type === 'SLOT' || definition.type === 'VARIANT') continue
      const value = editor.getInstanceComponentPropertyValue(instanceId, definition)
      // A swap choice the preview lacks is left at its default; a cleared text stays cleared.
      if (definition.type === 'INSTANCE_SWAP' && !next.preview.graph.getNode(value)) continue
      next.editor.setInstanceComponentProperty(next.preview.instanceId, definition.id, value)
    }
  }

  /**
   * The component the playground shows: an explored instance's own variant, which a set without
   * every combination could not reach one variant property at a time, or else the default one.
   */
  function previewComponent(graph: SceneGraph, root: SceneNode, fromInstance: string | null) {
    if (root.type !== 'COMPONENT_SET') return root
    const openedVariant = fromInstance ? editor.graph.getNode(fromInstance)?.componentId : undefined
    const variant = openedVariant ? graph.getNode(openedVariant) : undefined
    return variant?.parentId === root.id ? variant : defaultVariant(graph, root)
  }

  function buildPlayground(fromInstance: string | null = null) {
    disposePlayground()
    const origin = source.value
    const graph = origin?.graph
    const root = selectedId.value && graph ? graph.getNode(selectedId.value) : undefined
    if (!origin || !graph || !root) return
    const component = previewComponent(graph, root, fromInstance)
    if (!component) return
    // The explored instance's swap choices come along, so it starts as it is even when one is
    // neither the component's own nor a preferred one.
    const opened = fromInstance ? editor.graph.getNode(fromInstance) : undefined
    const slots = opened ? slotContent(editor.graph, opened) : new Map<string, string[]>()
    const include = fromInstance
      ? [
          ...editor
            .getInstanceComponentPropertyDefinitions(fromInstance)
            .filter((definition) => definition.type === 'INSTANCE_SWAP')
            .map((definition) =>
              editor.getInstanceComponentPropertyValue(fromInstance, definition)
            ),
          ...[...slots.values()].flat()
        ]
      : []
    try {
      const preview = createComponentPreview(graph, component.id, include)
      const privateEditor = createEditor({
        graph: preview.graph,
        state: shallowReactive(createDefaultEditorState(preview.pageId)),
        loadFont,
        skipInitialGraphSetup: true
      })
      const next = { key: ++playgroundKey, editor: privateEditor, preview, root, source: origin }
      if (fromInstance) applyInstanceValues(next, fromInstance, slots)
      playground.value = next
    } catch (cause) {
      toast.error(operationFailed(cause))
    }
  }

  /** A source that has loaded opens on its first component unless one was asked for. */
  function ensureSelection() {
    if (!libraryBrowserRequest.value || !source.value) return
    if (selectedId.value && source.value.graph.getNode(selectedId.value)) return
    selectedId.value = firstComponentId.value
  }
  watch([source, firstComponentId], ensureSelection)

  // Each opening starts on what it was asked for, with a fresh search.
  watch(libraryBrowserRequest, (value) => {
    // Closing keeps the playground drawn while the dialog animates out; the next opening or the
    // end of the dialog disposes it.
    if (!value) return
    query.value = ''
    stage.value = 'playground'
    let nodeId = value.nodeId ?? null
    if (value.instanceId) nodeId = editor.graph.getNode(value.instanceId)?.componentId ?? null
    // A variant opens as its set, so the matrix and every variant property come with it.
    const node = nodeId ? editor.graph.getNode(nodeId) : undefined
    const parent = node?.parentId ? editor.graph.getNode(node.parentId) : undefined
    if (!value.libraryId && parent?.type === 'COMPONENT_SET') nodeId = parent.id
    libraryId.value = null
    selectLibrary(value.libraryId ?? null)
    selectedId.value = nodeId
    ensureSelection()
  })

  // Each opening builds a playground afresh, even on the component the last one showed.
  watch([selectedId, () => source.value?.graph, libraryBrowserRequest], () => {
    if (libraryBrowserRequest.value) buildPlayground(openedInstance())
  })

  /** The instance the browser was opened from, while its component is the one selected. */
  function openedInstance(): string | null {
    const instanceId = libraryBrowserRequest.value?.instanceId
    if (!instanceId || libraryId.value !== null) return null
    const componentId = editor.graph.getNode(instanceId)?.componentId
    const component = componentId ? editor.graph.getNode(componentId) : undefined
    const root =
      component?.parentId && editor.graph.getNode(component.parentId)?.type === 'COMPONENT_SET'
        ? component.parentId
        : componentId
    return root === selectedId.value ? instanceId : null
  }

  const instance = computed(() => {
    const current = playground.value
    void current?.editor.state.sceneVersion
    return current ? (current.preview.graph.getNode(current.preview.instanceId) ?? null) : null
  })
  const variantSet = computed(() => {
    const current = playground.value
    const componentId = instance.value?.componentId
    const component = componentId ? current?.preview.graph.getNode(componentId) : undefined
    const parent = component?.parentId ? current?.preview.graph.getNode(component.parentId) : null
    return parent?.type === 'COMPONENT_SET' ? parent : null
  })
  /** The colour of the page the component was designed on, which the stage draws it over. */
  const stageColor = computed(() => {
    const root = playground.value?.root
    const graph = source.value?.graph
    if (!root || !graph) return undefined
    const pageId = graph.pageOf(root.id)
    return colorToCSS(getPageColor(pageId ? graph.getNode(pageId) : undefined))
  })
  const matrix = computed(() =>
    playground.value && variantSet.value
      ? variantMatrix(playground.value.preview.graph, variantSet.value)
      : null
  )
  /** The variants of the selected set, which a set the matrix cannot lay out lists plainly. */
  const variants = computed(() => {
    const set = variantSet.value
    const graph = playground.value?.preview.graph
    if (!set || !graph) return []
    return graph.getChildren(set.id).filter((child) => child.type === 'COMPONENT')
  })
  watch(variants, (value) => {
    if (value.length === 0) stage.value = 'playground'
  })

  /** Switches the playground to `variant`, keeping its other property values. */
  function chooseVariant(variant: SceneNode) {
    const current = playground.value
    if (!current) return
    if (showPreviewVariant(current.preview, variant.id)) current.editor.requestRender()
    stage.value = 'playground'
  }

  /**
   * The playground's non-variant values that differ from their defaults, for the document: a
   * cleared text stays cleared, and a swap choice the document cannot hold is left out.
   */
  async function changedValues(
    current: LibraryPlayground,
    toDocument: (id: string) => Promise<string | null>
  ) {
    const { instanceId } = current.preview
    const values: Array<{ id: string; value: string }> = []
    for (const definition of current.editor.getInstanceComponentPropertyDefinitions(instanceId)) {
      if (definition.type === 'VARIANT' || definition.type === 'SLOT') continue
      const value = current.editor.getInstanceComponentPropertyValue(instanceId, definition)
      if (value === definition.defaultValue) continue
      if (definition.type !== 'INSTANCE_SWAP') {
        values.push({ id: definition.id, value })
        continue
      }
      const swap = await toDocument(value)
      if (swap) values.push({ id: definition.id, value: swap })
    }
    return values
  }

  /** This document's copy of a library node, found by the library node it was copied from. */
  function documentCopyOf(libraryId: string, sourceNodeId: string): string | null {
    for (const node of editor.graph.nodes.values()) {
      const origin = node.librarySource
      if (
        node.type === 'COMPONENT' &&
        origin?.sourceNodeId === sourceNodeId &&
        origin.identity.libraryId === libraryId
      )
        return node.id
    }
    return null
  }

  /**
   * This document's copy of a library component, copied in from its library when the document
   * has none: the very variant chosen, by the library node it came from, or by its values when
   * the copy does not record one.
   */
  async function libraryCopy(origin: BrowsedSource, node: SceneNode): Promise<string | null> {
    const { revision, libraryId, graph } = origin
    if (!revision || !libraryId) return node.id
    const existing = documentCopyOf(libraryId, node.id)
    if (existing) return existing
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    const rootId = parent?.type === 'COMPONENT_SET' ? parent.id : node.id
    const asset = revision.manifest.assets.find((item) => item.sourceId === rootId)
    if (!asset) return null
    const materialized = await service.materialize(
      editor,
      libraryId,
      revision.manifest.revisionId,
      asset.key
    )
    const copied = documentCopyOf(libraryId, node.id)
    if (copied) return copied
    if (!materialized.componentSetId) return materialized.componentId
    return (
      editor.findVariantByValues(materialized.componentSetId, node.componentPropertyValues)?.id ??
      null
    )
  }

  /** The document's component for the playground's variant. */
  function documentComponent(current: LibraryPlayground): Promise<string | null> {
    const variantId = instance.value?.componentId
    const variant = variantId ? current.source.graph.getNode(variantId) : undefined
    return variant ? libraryCopy(current.source, variant) : Promise.resolve(null)
  }

  /** A swap choice in the document: the file's own component, or the library's copy of it. */
  function documentSwap(current: LibraryPlayground, previewId: string): Promise<string | null> {
    const node = current.source.graph.getNode(previewId)
    return node?.type === 'COMPONENT' ? libraryCopy(current.source, node) : Promise.resolve(null)
  }

  /** The playground's slot content, with each component as the document holds it. */
  async function documentSlots(current: LibraryPlayground) {
    const instance = current.preview.graph.getNode(current.preview.instanceId)
    const content = instance ? slotContent(current.preview.graph, instance) : new Map()
    const slots = new Map<string, string[]>()
    for (const [propertyId, componentIds] of content) {
      const mapped: string[] = []
      for (const componentId of componentIds) {
        const copy = await documentSwap(current, componentId)
        if (copy) mapped.push(copy)
      }
      slots.set(propertyId, mapped)
    }
    return slots
  }

  async function insert() {
    const current = playground.value
    if (!current || inserting.value) return
    inserting.value = true
    const request = libraryBrowserRequest.value
    try {
      const componentId = await documentComponent(current)
      if (!componentId) return
      const values = await changedValues(current, (id) => documentSwap(current, id))
      const slots = await documentSlots(current)
      // An insert that finishes after the browser closed or opened anew places nothing.
      if (libraryBrowserRequest.value !== request) return
      const { parentId, x, y } = instancePlacement(editor, componentId)
      editor.undo.runBatch(`Insert ${current.root.name}`, () => {
        const id = editor.createInstanceFromComponent(componentId, x, y, parentId)
        if (!id) return
        for (const value of values) editor.setInstanceComponentProperty(id, value.id, value.value)
        fillSlots(editor, id, slots)
        // Adding to a slot selects what it added; the inserted instance is what stays selected.
        editor.select([id])
      })
      editor.requestRender()
      closeLibraryBrowser()
    } catch (cause) {
      toast.error(operationFailed(cause))
    } finally {
      inserting.value = false
    }
  }

  function goToMainComponent() {
    const root = playground.value?.root
    if (!root || libraryId.value !== null) return
    closeLibraryBrowser()
    void editor.focusComponent(root.id)
  }

  onScopeDispose(disposePlayground)

  return {
    open,
    request,
    libraryId,
    libraries,
    fileComponentCount: computed(() => fileComponentList.value.length),
    source,
    tree,
    query,
    stage,
    loading,
    selectedId,
    playground,
    instance,
    stageColor,
    matrix,
    variants,
    inserting,
    selectLibrary,
    chooseVariant,
    reset: () => buildPlayground(),
    insert,
    goToMainComponent
  }
}
