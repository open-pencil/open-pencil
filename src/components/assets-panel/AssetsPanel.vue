<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  DialogClose,
  DialogTitle
} from 'reka-ui'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'

import { canvasRootId } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { cycleSafeParent } from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { focusStyles } from '@open-pencil/theme'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { followWorkspaceLibraries } from '@/app/cloud/integration'
import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { openExternalLink } from '@/app/shell/ui'
import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import { findAssetPage } from '@/components/assets-panel/page'
import { nodeIcon } from '@/components/icons'
import { useLibraryEntry } from '@/components/libraries/useLibraryEntry'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogRoot, useDialogUI } from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import { useHeldContent } from '@/components/ui/overlay/held'
import Tip from '@/components/ui/overlay/Tip.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import type { SegmentedControlOption } from '@/components/ui/select/SegmentedControl.vue'
import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_LIST_THUMBNAIL_SIZE } from '@/constants'

type AssetView = 'grid' | 'list'

type LocalAsset = {
  id: string
  name: string
  node: SceneNode
  componentId: string | null
  variants: Array<{ name: string; values: string[] }>
  variantCount: number
  hasConflicts: boolean
  sourceLibraryKey: string | null
  /** The thumbnail a library revision carries for the asset. */
  thumbnail: Uint8Array | null
  description: string
  docsURL: string | null
  libraryId: string | null
  revisionId: string | null
  assetKey: string | null
  libraryName: string | null
  pageId: string
  pageName: string
}

type AssetGroup = {
  pageId: string
  pageName: string
  assets: LocalAsset[]
}

const editor = useEditorStore()
const libraryService = useLibraryService()
const remoteAssets = libraryService.enabledAssets
const { locale } = useLocale()
const panels = useMessages('panels')
const libraryMessages = useMessages('panels/libraries')
const commands = useMessages('commands')
const query = ref('')
const assetView = ref<AssetView>('grid')
const detailsOpen = ref(false)
const { updateCount: libraryUpdateCount, openManager: openLibraries } = useLibraryEntry(
  editor,
  libraryService
)
const selectedAssetId = ref<string | null>(null)
const previewBlob = shallowRef<Blob | null>(null)
const previewURL = useObjectUrl(previewBlob)
const previewLoading = ref(false)
const insertingAssetId = ref<string | null>(null)
let previewRequestId = 0
const insertButton = {
  color: 'neutral' as const,
  variant: 'ghost' as const,
  size: 'sm' as const,
  shape: 'square' as const
}
const primaryButton = { color: 'primary' as const, variant: 'solid' as const, size: 'md' as const }
const dialog = useDialogUI()
const contextMenu = useMenuUI({ content: 'min-w-44' })
const viewOptions = computed((): SegmentedControlOption<AssetView>[] => [
  { value: 'grid', label: libraryMessages.value.gridView },
  { value: 'list', label: libraryMessages.value.listView }
])
const viewUI = { root: 'w-16', item: 'px-1' }

function componentSetVariantInfo(componentSetId: string) {
  return [...editor.collectVariantOptions(componentSetId)].map(([name, values]) => ({
    name,
    values: [...values].sort((a, b) => a.localeCompare(b, locale.value))
  }))
}

const graphNodes = computed(() => ({
  sceneVersion: editor.state.sceneVersion,
  nodes: [...editor.graph.nodes.values()]
}))

const assetNodes = computed(() =>
  graphNodes.value.nodes.filter(
    (node) => node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
  )
)

const pageByNodeId = computed(() => {
  const pages = new Map<string, { id: string; name: string }>()
  for (const node of assetNodes.value) {
    const page = findAssetPage(node, editor.graph)
    if (page) pages.set(node.id, { id: page.id, name: page.name })
  }
  return pages
})

const assets = computed<LocalAsset[]>(() => {
  const local = assetNodes.value
    .filter((node) => !node.librarySource?.readOnly)
    .filter((node) => {
      if (node.type === 'COMPONENT_SET') return true
      const parent = node.parentId ? editor.graph.getNode(node.parentId) : null
      return parent?.type !== 'COMPONENT_SET'
    })
    .map((node) => {
      const defaultVariant =
        node.type === 'COMPONENT_SET' ? editor.getDefaultVariantForComponentSet(node.id) : node
      const conflicts =
        node.type === 'COMPONENT_SET' ? editor.getComponentSetVariantConflicts(node.id) : []
      const variants = node.type === 'COMPONENT_SET' ? componentSetVariantInfo(node.id) : []
      const page = pageByNodeId.value.get(node.id)
      return {
        id: node.id,
        name: node.name,
        node,
        componentId: defaultVariant?.id ?? null,
        variants,
        variantCount: node.type === 'COMPONENT_SET' ? node.childIds.length : 0,
        hasConflicts: conflicts.length > 0,
        sourceLibraryKey: node.sourceLibraryKey,
        thumbnail: null,
        description: node.symbolDescription,
        docsURL: node.symbolLinks[0]?.uri ?? null,
        libraryId: null,
        revisionId: null,
        assetKey: null,
        libraryName: null,
        pageId: page?.id ?? editor.state.currentPageId,
        pageName: page?.name ?? panels.value.page
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale.value))
  const remote = remoteAssets.value.map(({ libraryId, libraryName, revisionId, asset }) => ({
    id: `${libraryId}:${asset.key}`,
    name: asset.name,
    node: createDefaultNode(() => asset.sourceId, asset.type, {
      name: asset.name,
      symbolDescription: asset.description,
      sourceLibraryKey: asset.key
    }),
    componentId: null,
    variants: [],
    variantCount: 0,
    hasConflicts: false,
    sourceLibraryKey: asset.key,
    thumbnail: asset.thumbnail ?? null,
    description: asset.description,
    docsURL: null,
    libraryId,
    revisionId,
    assetKey: asset.key,
    libraryName,
    pageId: `library:${libraryId}`,
    pageName: libraryName
  }))
  return [...local, ...remote]
})

const filteredAssets = computed(() => {
  const normalized = query.value.trim().toLowerCase()
  if (!normalized) return assets.value
  return assets.value.filter((asset) => asset.name.toLowerCase().includes(normalized))
})

const assetGroups = computed<AssetGroup[]>(() => {
  const groups = new Map<string, AssetGroup>()
  for (const asset of filteredAssets.value) {
    const group = groups.get(asset.pageId) ?? {
      pageId: asset.pageId,
      pageName: asset.pageName,
      assets: []
    }
    group.assets.push(asset)
    groups.set(asset.pageId, group)
  }
  return [...groups.values()].sort((a, b) => a.pageName.localeCompare(b.pageName, locale.value))
})

const selectedAsset = computed(
  () => assets.value.find((asset) => asset.id === selectedAssetId.value) ?? null
)
const selectedPreviewNodeId = computed(() => selectedAsset.value?.componentId ?? null)
// An asset deleted while its details are open closes them; they keep showing it as they fade.
const shownAsset = useHeldContent(selectedAsset)
watch(selectedAsset, (asset) => {
  if (!asset) detailsOpen.value = false
})

onMounted(() => {
  followWorkspaceLibraries(editor, libraryService)
  void libraryService.refresh(editor)
})

function clearPreview() {
  previewBlob.value = null
}

async function updatePreview(opening = false) {
  // Closing keeps the preview the dialog showed while it animates out.
  if (!detailsOpen.value && !opening) return
  const requestId = ++previewRequestId
  const nodeId = selectedPreviewNodeId.value
  if (!nodeId) {
    clearPreview()
    return
  }

  const node = editor.getNode(nodeId)
  if (!node) {
    clearPreview()
    return
  }

  previewLoading.value = true
  try {
    const maxSize = Math.max(node.width, node.height, 1)
    const scale = Math.min(176 / maxSize, 2)
    const data = await editor.renderExportImage([nodeId], scale, 'PNG', selectedAsset.value?.pageId)
    if (requestId !== previewRequestId) return
    previewBlob.value = data ? new Blob([data], { type: 'image/png' }) : null
  } catch {
    if (requestId === previewRequestId) clearPreview()
  } finally {
    if (requestId === previewRequestId) previewLoading.value = false
  }
}

watch(
  [detailsOpen, selectedPreviewNodeId, () => editor.state.sceneVersion],
  () => updatePreview(),
  {
    flush: 'post'
  }
)

/** Renders the preview before opening, so the dialog never shows another asset's or none. */
async function openDetails(asset: LocalAsset) {
  if (asset.id !== selectedAssetId.value) clearPreview()
  selectedAssetId.value = asset.id
  await updatePreview(true)
  detailsOpen.value = true
}

function insertionPoint(component: SceneNode, parentId: string) {
  const canvasCenter = editor.viewportCanvasCenter()
  const center = editor.screenToCanvas(canvasCenter.x, canvasCenter.y)
  const parentOffset =
    parentId === editor.state.currentPageId
      ? { x: 0, y: 0 }
      : editor.graph.getAbsolutePosition(parentId)
  return {
    x: center.x - parentOffset.x - component.width / 2,
    y: center.y - parentOffset.y - component.height / 2
  }
}

async function resolveAssetComponent(asset: LocalAsset): Promise<string | null> {
  if (asset.componentId) return asset.componentId
  if (!asset.libraryId || !asset.revisionId || !asset.assetKey) return null
  insertingAssetId.value = asset.id
  try {
    const result = await libraryService.materialize(
      editor,
      asset.libraryId,
      asset.revisionId,
      asset.assetKey
    )
    return result.componentId
  } finally {
    insertingAssetId.value = null
  }
}

async function insertAsset(asset: LocalAsset) {
  const componentId = await resolveAssetComponent(asset)
  if (!componentId) return
  const component = editor.graph.getNode(componentId)
  if (!component) return
  const parentId = cycleSafeParent(
    editor.graph,
    editor.state.enteredContainerId ?? canvasRootId(editor.graph, editor.state),
    [componentId]
  )
  const point = insertionPoint(component, parentId)
  editor.createInstanceFromComponent(componentId, point.x, point.y, parentId)
  editor.requestRender()
}

function onDragStart(event: DragEvent, asset: LocalAsset) {
  if (!event.dataTransfer || !asset.componentId) return
  event.dataTransfer.setData('application/x-openpencil-component', asset.componentId)
  event.dataTransfer.effectAllowed = 'copy'
}

function focusAsset(asset: LocalAsset) {
  if (asset.libraryId) return
  void editor.focusComponent(asset.id)
}

function onAssetKeydown(event: KeyboardEvent, asset: LocalAsset) {
  if ((event.metaKey || event.ctrlKey) && event.code === 'Enter') {
    event.preventDefault()
    void openDetails(asset)
    return
  }
  if (event.code === 'Enter' || event.code === 'Space') {
    event.preventDefault()
    void insertAsset(asset)
  }
}

async function insertSelectedAsset() {
  if (!selectedAsset.value) return
  await insertAsset(selectedAsset.value)
  detailsOpen.value = false
}
</script>

<template>
  <section data-test-id="assets-panel" class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div class="flex shrink-0 items-center gap-2 px-2 py-2">
      <AppInput
        v-model="query"
        type="search"
        data-test-id="assets-search"
        size="sm"
        class="min-w-0 flex-1"
        :placeholder="libraryMessages.searchLocalComponents"
      />
      <AppButton
        v-bind="insertButton"
        class="relative"
        :aria-label="
          libraryUpdateCount > 0
            ? libraryMessages.reviewLibraryUpdates
            : libraryMessages.manageLibraries
        "
        @click="openLibraries"
      >
        <icon-lucide-library class="size-3.5" />
        <span
          v-if="libraryUpdateCount > 0"
          class="absolute top-0.5 inset-e-0.5 min-w-2.5 rounded-full bg-accent px-0.5 text-center text-5xs leading-2.5 text-on-accent"
        >
          {{ libraryUpdateCount }}
        </span>
      </AppButton>
      <SegmentedControl
        v-model="assetView"
        data-test-id="assets-view-toggle"
        :options="viewOptions"
        :label="libraryMessages.assetView"
        :ui="viewUI"
      >
        <template #option="{ option }">
          <icon-lucide-layout-grid v-if="option.value === 'grid'" class="size-3" />
          <icon-lucide-list v-else class="size-3" />
        </template>
      </SegmentedControl>
    </div>

    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
      <section v-for="group in assetGroups" :key="group.pageId" class="mb-3">
        <h2 class="mb-1 px-1 text-2xs font-semibold text-muted">
          {{ group.pageName }}
        </h2>
        <div :class="assetView === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-0.5'">
          <AppContextMenuRoot v-for="asset in group.assets" :key="asset.id">
            <AppContextMenuTrigger as-child>
              <div
                role="button"
                tabindex="0"
                data-test-id="asset-item"
                :data-asset-id="asset.id"
                :draggable="!!asset.componentId"
                :aria-busy="insertingAssetId === asset.id"
                :class="[
                  'group/asset rounded text-start text-xs text-surface hover:bg-hover',
                  focusStyles.ring,
                  assetView === 'grid'
                    ? 'flex min-w-0 flex-col items-center gap-1 p-1.5'
                    : 'flex w-full items-center gap-2 px-1.5 py-1'
                ]"
                @click="void openDetails(asset)"
                @keydown="onAssetKeydown($event, asset)"
                @dragstart="onDragStart($event, asset)"
              >
                <AssetThumbnail
                  v-if="asset.componentId"
                  :node-id="asset.componentId"
                  :alt="`${asset.name} preview`"
                  :size="
                    assetView === 'grid' ? ASSET_GRID_THUMBNAIL_SIZE : ASSET_LIST_THUMBNAIL_SIZE
                  "
                />
                <!-- A library asset without a drawn thumbnail keeps the box, with its kind's icon. -->
                <AssetThumbnail
                  v-else
                  :png="asset.thumbnail ?? undefined"
                  :alt="`${asset.name} preview`"
                  :size="
                    assetView === 'grid' ? ASSET_GRID_THUMBNAIL_SIZE : ASSET_LIST_THUMBNAIL_SIZE
                  "
                >
                  <component :is="nodeIcon(asset.node)" class="size-4 text-component" />
                </AssetThumbnail>
                <span :class="assetView === 'grid' ? 'w-full min-w-0' : 'min-w-0 flex-1'">
                  <span class="flex min-w-0 items-center gap-1">
                    <!-- An icon before the name, not a word after it, so a long name keeps its room. -->
                    <Tip v-if="asset.sourceLibraryKey" :label="libraryMessages.assetLibraryBadge">
                      <span
                        data-test-id="asset-library-badge"
                        role="img"
                        :aria-label="libraryMessages.assetLibraryBadge"
                        class="flex shrink-0 text-component"
                      >
                        <icon-lucide-library class="size-3" />
                      </span>
                    </Tip>
                    <span data-test-id="asset-name" class="truncate">{{ asset.name }}</span>
                  </span>
                  <span
                    v-if="assetView === 'list' && asset.variants.length > 0"
                    data-test-id="asset-variant-summary"
                    class="mt-0.5 block truncate text-3xs text-muted"
                  >
                    {{
                      panels.assetVariantSummary({
                        count: asset.variantCount,
                        names: asset.variants.map((variant) => variant.name).join(', ')
                      })
                    }}
                  </span>
                  <span
                    v-if="assetView === 'list' && asset.description"
                    data-test-id="asset-description"
                    class="mt-0.5 block truncate text-3xs text-muted"
                  >
                    {{ asset.description }}
                  </span>
                  <span
                    v-if="assetView === 'list' && asset.hasConflicts"
                    data-test-id="asset-variant-conflict"
                    class="mt-0.5 block truncate text-3xs text-warning"
                  >
                    {{ panels.duplicateVariantValues }}
                  </span>
                </span>
                <div v-if="assetView === 'list'" class="flex shrink-0 items-center">
                  <Tip v-if="asset.docsURL" :label="panels.openDocumentation">
                    <AppButton
                      v-bind="insertButton"
                      data-test-id="asset-docs"
                      @pointerdown.stop
                      @click.stop="asset.docsURL ? openExternalLink(asset.docsURL) : undefined"
                    >
                      <icon-lucide-book-open class="size-3" />
                    </AppButton>
                  </Tip>
                  <Tip :label="commands.createInstance">
                    <AppButton
                      v-bind="insertButton"
                      data-test-id="asset-insert"
                      :disabled="insertingAssetId === asset.id"
                      @pointerdown.stop
                      @click.stop="insertAsset(asset)"
                    >
                      <icon-lucide-plus class="size-3" />
                    </AppButton>
                  </Tip>
                </div>
              </div>
            </AppContextMenuTrigger>
            <ContextMenuPortal>
              <ContextMenuContent :class="contextMenu.content">
                <MenuScrollArea>
                  <ContextMenuItem
                    v-if="!asset.libraryId"
                    data-test-id="asset-context-go-to-main"
                    :class="contextMenu.item"
                    @select="focusAsset(asset)"
                  >
                    {{ panels.goToMainComponent }}
                  </ContextMenuItem>
                  <ContextMenuItem
                    data-test-id="asset-context-view-details"
                    :class="contextMenu.item"
                    @select="void openDetails(asset)"
                  >
                    {{ libraryMessages.viewDetails }}
                  </ContextMenuItem>
                </MenuScrollArea>
              </ContextMenuContent>
            </ContextMenuPortal>
          </AppContextMenuRoot>
        </div>
      </section>

      <AppPlaceholder
        v-if="filteredAssets.length === 0"
        data-test-id="assets-empty"
        :label="panels.noLocalComponents"
        size="compact"
      >
        <template #icon>
          <icon-lucide-component class="size-4" />
        </template>
      </AppPlaceholder>
    </div>

    <AppDialogRoot
      v-if="shownAsset"
      v-model:open="detailsOpen"
      size="lg"
      data-test-id="asset-details-dialog"
    >
      <div class="flex items-center justify-between border-b border-border px-4 py-3">
        <div class="flex min-w-0 items-center gap-2">
          <component :is="nodeIcon(shownAsset.node)" class="size-4 shrink-0 text-component" />
          <div class="min-w-0">
            <DialogTitle :class="dialog.title" class="truncate">{{ shownAsset.name }}</DialogTitle>
            <p class="mt-0.5 text-2xs text-muted">
              {{
                shownAsset.node.type === 'COMPONENT_SET' ? panels.componentSet : panels.component
              }}
              <span v-if="shownAsset.variantCount > 0">
                · {{ shownAsset.variantCount }} variants</span
              >
            </p>
          </div>
        </div>
        <DialogClose
          data-test-id="asset-details-close"
          class="flex size-7 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-hover hover:text-surface"
        >
          <icon-lucide-x class="size-4" />
        </DialogClose>
      </div>

      <div class="grid min-h-0 grid-cols-[16.25rem_1fr] gap-0">
        <div class="border-e border-border p-4">
          <div
            data-test-id="asset-details-preview"
            class="flex h-36 items-center justify-center overflow-hidden rounded-lg border border-border bg-canvas/60"
          >
            <img
              v-if="previewURL"
              data-test-id="asset-details-preview-image"
              :src="previewURL"
              :alt="`${shownAsset.name} preview`"
              class="max-h-30 max-w-52.5 object-contain"
            />
            <div v-else class="text-center">
              <icon-lucide-loader-2
                v-if="previewLoading"
                class="mx-auto size-5 animate-spin motion-reduce:animate-none text-muted"
              />
              <component
                v-else
                :is="nodeIcon(shownAsset.node)"
                class="mx-auto size-8 text-component"
              />
              <p class="mt-2 max-w-44 truncate text-xs font-medium text-surface">
                {{ shownAsset.name }}
              </p>
            </div>
          </div>
          <AppButton
            v-bind="primaryButton"
            data-test-id="asset-details-insert"
            class="mt-3 w-full"
            @click="insertSelectedAsset"
          >
            {{ panels.insertInstance }}
          </AppButton>
        </div>

        <div class="min-w-0 p-4">
          <section v-if="shownAsset.description" class="mb-4">
            <h3 class="text-2xs font-semibold text-muted">
              {{ panels.description }}
            </h3>
            <p data-test-id="asset-details-description" class="mt-1 text-xs leading-5 text-surface">
              {{ shownAsset.description }}
            </p>
          </section>

          <section v-if="shownAsset.sourceLibraryKey" class="mb-4">
            <h3 class="text-2xs font-semibold text-muted">
              {{ libraryMessages.assetLibraryBadge }}
            </h3>
            <p data-test-id="asset-details-library" class="mt-1 break-all text-xs text-muted">
              {{ shownAsset.sourceLibraryKey }}
            </p>
          </section>

          <section v-if="shownAsset.docsURL" class="mb-4">
            <h3 class="text-2xs font-semibold text-muted">
              {{ panels.documentation }}
            </h3>
            <AppButton
              color="primary"
              variant="link"
              size="xs"
              data-test-id="asset-details-docs"
              class="mt-1"
              @click="shownAsset.docsURL ? openExternalLink(shownAsset.docsURL) : undefined"
            >
              <icon-lucide-book-open class="size-3" />
              {{ panels.openDocs }}
            </AppButton>
          </section>

          <section v-if="shownAsset.variants.length > 0">
            <h3 class="text-2xs font-semibold text-muted">
              {{ panels.properties }}
            </h3>
            <div class="mt-2 flex flex-col gap-2">
              <div
                v-for="variant in shownAsset.variants"
                :key="variant.name"
                data-test-id="asset-details-property"
                class="rounded border border-border bg-input/40 px-2 py-1.5"
              >
                <div class="text-xs font-medium text-surface">{{ variant.name }}</div>
                <div class="mt-1 text-2xs text-muted">{{ variant.values.join(', ') }}</div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppDialogRoot>
  </section>
</template>
