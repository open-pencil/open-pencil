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
import type { ComponentPropertyType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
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

/** A property value as the playground shows it, with its definition's type. */
interface PropertyValue {
  id: string
  value: string
  /** Property IDs repeat across components, so each value keeps its own definition's type. */
  type: ComponentPropertyType
}

/** An instance in a slot: its component, and the property values the playground shows for it. */
interface SlotItem {
  componentId: string
  values: PropertyValue[]
}

type PropertyReader = Pick<
  Editor,
  'graph' | 'getInstanceComponentPropertyDefinitions' | 'getInstanceComponentPropertyValue'
>

/**
 * The property values `instanceId` shows, its variant and slots aside. Text and boolean values are
 * all kept, since the document's copy of the component may hold other defaults; a swap is kept
 * only when it leaves its default, so an insert brings no component the playground did not pick.
 */
function shownProperties(reader: PropertyReader, instanceId: string): PropertyValue[] {
  return reader.getInstanceComponentPropertyDefinitions(instanceId).flatMap((definition) => {
    if (definition.type === 'VARIANT' || definition.type === 'SLOT') return []
    const value = reader.getInstanceComponentPropertyValue(instanceId, definition)
    return definition.type === 'INSTANCE_SWAP' && value === definition.defaultValue
      ? []
      : [{ id: definition.id, value, type: definition.type }]
  })
}

type PropertyWriter = PropertyReader & Pick<Editor, 'setInstanceComponentProperty'>

/** Sets each of `values` on `instanceId` where the instance does not already show it. */
function applyProperties(
  target: PropertyWriter,
  instanceId: string,
  values: readonly PropertyValue[]
) {
  const definitions = target.getInstanceComponentPropertyDefinitions(instanceId)
  for (const value of values) {
    const definition = definitions.find(
      (candidate) => candidate.id === value.id && candidate.type === value.type
    )
    if (!definition) continue
    if (target.getInstanceComponentPropertyValue(instanceId, definition) === value.value) continue
    target.setInstanceComponentProperty(instanceId, value.id, value.value)
  }
}

/**
 * The instances in each slot `instance` fills itself, by slot property, with their values; other
 * layers in a slot have no component to bring along.
 */
function slotContent(reader: PropertyReader, instance: SceneNode): Map<string, SlotItem[]> {
  const { graph } = reader
  const content = new Map<string, SlotItem[]>()
  for (const frame of instanceSlotFrames(graph, instance)) {
    const propertyId = slotPropertyId(frame)
    if (!propertyId || !ownsSlotContent(graph, frame, propertyId)) continue
    content.set(
      propertyId,
      graph
        .getChildren(frame.id)
        .flatMap((child) =>
          child.type === 'INSTANCE' && child.componentId
            ? [{ componentId: child.componentId, values: shownProperties(reader, child.id) }]
            : []
        )
    )
  }
  return content
}

/** The components an insert nests in the instance it places: slot content and swap choices. */
function nestedComponents(
  values: readonly PropertyValue[],
  slots: ReadonlyMap<string, readonly SlotItem[]>
): string[] {
  const swaps = (list: readonly PropertyValue[]) =>
    list.flatMap((value) => (value.type === 'INSTANCE_SWAP' ? [value.value] : []))
  return [
    ...swaps(values),
    ...[...slots.values()].flat().flatMap((item) => [item.componentId, ...swaps(item.values)])
  ]
}

/** Fills the slots of `instanceId` with instances of the components `content` lists, as they were. */
function fillSlots(
  target: PropertyWriter & Pick<Editor, 'clearSlot' | 'addInstanceToSlot'>,
  instanceId: string,
  content: ReadonlyMap<string, readonly SlotItem[]>
) {
  const instance = target.graph.getNode(instanceId)
  if (!instance) return
  for (const frame of instanceSlotFrames(target.graph, instance)) {
    const items = content.get(slotPropertyId(frame) ?? '')
    if (!items) continue
    target.clearSlot(frame.id)
    for (const item of items) {
      const added = target.addInstanceToSlot(frame.id, item.componentId)
      if (added) applyProperties(target, added, item.values)
    }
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
      const next = await service.getRevision(id, revisionId, editor)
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
    // A component with slots brings the whole source along, so its slots offer what the
    // document's would. An explored instance comes as it is, with its values and slot content.
    const slotted = root.componentPropertyDefinitions.some((item) => item.type === 'SLOT')
    const include = slotted ? origin.components.map((node) => node.id) : []
    try {
      const preview = createComponentPreview(graph, component.id, {
        include,
        instanceId: fromInstance ?? undefined
      })
      const privateEditor = createEditor({
        graph: preview.graph,
        state: shallowReactive(createDefaultEditorState(preview.pageId)),
        loadFont,
        skipInitialGraphSetup: true
      })
      const next = { key: ++playgroundKey, editor: privateEditor, preview, root, source: origin }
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
   * `values` as the document holds them: each swap choice becomes the document's copy, and one
   * the document cannot hold is left out.
   */
  async function documentValues(current: LibraryPlayground, values: readonly PropertyValue[]) {
    const mapped: PropertyValue[] = []
    for (const value of values) {
      if (value.type !== 'INSTANCE_SWAP') mapped.push(value)
      else {
        const swap = await documentSwap(current, value.value)
        if (swap) mapped.push({ ...value, value: swap })
      }
    }
    return mapped
  }

  /** This document's copy of a library node, found by the library node it was copied from. */
  function documentCopyOf(
    libraryId: string,
    sourceNodeId: string,
    type: 'COMPONENT' | 'COMPONENT_SET' = 'COMPONENT'
  ): string | null {
    for (const node of editor.graph.nodes.values()) {
      const origin = node.librarySource
      if (
        node.type === type &&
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
    if (!asset) {
      // A variant of a set the library does not publish came in with the component that uses
      // it; a published set is copied in from the loaded revision below instead.
      const setCopy = rootId !== node.id ? documentCopyOf(libraryId, rootId, 'COMPONENT_SET') : null
      return setCopy
        ? (editor.findVariantByValues(setCopy, node.componentPropertyValues)?.id ?? null)
        : null
    }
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

  /** The document's component for `variantId`, the playground's variant when Insert began. */
  function documentComponent(
    current: LibraryPlayground,
    variantId: string | null | undefined
  ): Promise<string | null> {
    const variant = variantId ? current.source.graph.getNode(variantId) : undefined
    return variant ? libraryCopy(current.source, variant) : Promise.resolve(null)
  }

  /** A swap choice in the document: the file's own component, or the library's copy of it. */
  function documentSwap(current: LibraryPlayground, previewId: string): Promise<string | null> {
    const node = current.source.graph.getNode(previewId)
    return node?.type === 'COMPONENT' ? libraryCopy(current.source, node) : Promise.resolve(null)
  }

  /** Slot `content`, with each component and swap choice as the document holds it. */
  async function documentSlots(
    current: LibraryPlayground,
    content: ReadonlyMap<string, readonly SlotItem[]>
  ) {
    const slots = new Map<string, SlotItem[]>()
    for (const [propertyId, items] of content) {
      const mapped: SlotItem[] = []
      for (const item of items) {
        const componentId = await documentSwap(current, item.componentId)
        if (!componentId) continue
        mapped.push({ componentId, values: await documentValues(current, item.values) })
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
    // The playground stays editable while copies load, so what it shows is read before any wait.
    const { instanceId } = current.preview
    const variantId = current.preview.graph.getNode(instanceId)?.componentId
    const shown = shownProperties(current.editor, instanceId)
    const previewInstance = current.preview.graph.getNode(instanceId)
    const content = previewInstance
      ? slotContent(current.editor, previewInstance)
      : new Map<string, SlotItem[]>()
    try {
      const componentId = await documentComponent(current, variantId)
      if (!componentId) return
      const values = await documentValues(current, shown)
      const slots = await documentSlots(current, content)
      // An insert that finishes after the browser closed or opened anew places nothing.
      if (libraryBrowserRequest.value !== request) return
      // Slot content and swaps land inside the instance, so none may nest its own container.
      const { parentId, x, y } = instancePlacement(
        editor,
        componentId,
        nestedComponents(values, slots)
      )
      editor.undo.runBatch(`Insert ${current.root.name}`, () => {
        const id = editor.createInstanceFromComponent(componentId, x, y, parentId)
        if (!id) return
        applyProperties(editor, id, values)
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
