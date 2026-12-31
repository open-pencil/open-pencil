<script setup lang="ts">
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal } from 'reka-ui'
import { computed, onMounted, ref, watch } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { focusStyles } from '@open-pencil/theme'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { instancePlacement, openLibraryBrowser, useLibraryService } from '@/app/libraries'
import { remToPx } from '@/app/shell/root-font-size'
import { openExternalLink } from '@/app/shell/ui'
import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import { findAssetPage } from '@/components/assets-panel/page'
import ProjectComponentRow from '@/components/assets-panel/ProjectComponentRow.vue'
import ProjectModuleRow from '@/components/assets-panel/ProjectModuleRow.vue'
import ProjectPlaceBar from '@/components/assets-panel/ProjectPlaceBar.vue'
import { assetRows, type AssetView } from '@/components/assets-panel/rows'
import { useProjectComponentList } from '@/components/assets-panel/useProjectComponentList'
import { nodeIcon } from '@/components/icons'
import { useLibraryEntry } from '@/components/libraries/useLibraryEntry'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { useVirtualRows } from '@/components/ui/list/useVirtualRows'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import type { SegmentedControlOption } from '@/components/ui/select/SegmentedControl.vue'
import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_LIST_THUMBNAIL_SIZE } from '@/constants'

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
const browserMessages = useMessages('panels/libraries/browser')
const commands = useMessages('commands')
const query = ref('')
const assetView = ref<AssetView>('grid')
const { updateCount: libraryUpdateCount, openManager: openLibraries } = useLibraryEntry(
  editor,
  libraryService
)
const insertingAssetId = ref<string | null>(null)
const insertButton = {
  color: 'neutral' as const,
  variant: 'ghost' as const,
  size: 'sm' as const,
  shape: 'square' as const
}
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

const assetNodes = computed(() => {
  void editor.state.sceneVersion
  return editor.graph.getComponentNodes()
})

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

const project = useProjectComponentList(() => query.value)
const rows = computed(() => [
  ...project.rows.value,
  ...assetRows(assetGroups.value, assetView.value)
])
const { list, containerProps, wrapperProps, scrollTo } = useVirtualRows(rows, {
  height: (row) => remToPx(row.height),
  overscan: 6
})
watch([query, assetView], () => {
  if (rows.value.length > 0) scrollTo(0)
})

onMounted(() => {
  void libraryService.refresh(editor)
})

/** Opens the component browser on `asset`, where it can be tried out before inserting. */
function openDetails(asset: LocalAsset) {
  openLibraryBrowser(
    asset.libraryId ? { libraryId: asset.libraryId, nodeId: asset.node.id } : { nodeId: asset.id }
  )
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
  if (!editor.graph.getNode(componentId)) return
  const { parentId, x, y } = instancePlacement(editor, componentId)
  editor.createInstanceFromComponent(componentId, x, y, parentId)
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
    openDetails(asset)
    return
  }
  if (event.code === 'Enter' || event.code === 'Space') {
    event.preventDefault()
    void insertAsset(asset)
  }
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
      <Tip :label="browserMessages.openBrowser">
        <AppButton
          v-bind="insertButton"
          data-test-id="assets-browse"
          :aria-label="browserMessages.openBrowser"
          @click="openLibraryBrowser()"
        >
          <icon-lucide-square-arrow-out-up-right class="size-3.5" />
        </AppButton>
      </Tip>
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

    <div v-bind="containerProps" data-slot="asset-scroll" class="min-h-0 flex-1 px-2 pb-2">
      <div v-bind="wrapperProps">
        <div
          v-for="{ data: row } in list"
          :key="row.key"
          data-slot="asset-row"
          :style="{ height: `${row.height}rem` }"
          :class="{
            'grid grid-cols-2 items-start gap-x-2': row.kind === 'assets' && assetView === 'grid'
          }"
        >
          <h2
            v-if="row.kind === 'heading'"
            class="truncate px-1 text-2xs leading-4 font-semibold text-muted"
          >
            {{ row.label }}
          </h2>
          <ProjectModuleRow
            v-else-if="row.kind === 'module'"
            :label="row.label"
            :count="row.count"
            :open="row.open"
            @toggle="project.toggleModule(row.module)"
          />
          <ProjectComponentRow
            v-else-if="row.kind === 'component'"
            :class="{ 'ms-4': row.nested }"
            :name="row.component.name"
            :detail="row.detail"
            :selected="project.isSelected(row.component.key)"
            :selecting="project.selected.value.length > 0"
            :busy="project.isPlacing(row.component.key)"
            @pick="project.pick($event, row.component)"
            @toggle="project.toggle(row.component.key)"
            @dragstart="project.onDragStart($event, row.component)"
          />
          <AppContextMenuRoot
            v-for="asset in row.kind === 'assets' ? row.assets : []"
            :key="asset.id"
          >
            <AppContextMenuTrigger as-child>
              <div
                role="button"
                tabindex="0"
                data-test-id="asset-item"
                :data-asset-id="asset.id"
                :draggable="!!asset.componentId"
                :aria-busy="insertingAssetId === asset.id"
                :class="[
                  'group/asset rounded text-start text-xs leading-4 text-surface hover:bg-hover',
                  focusStyles.ring,
                  assetView === 'grid'
                    ? 'flex min-w-0 flex-col items-center gap-1 p-1.5'
                    : 'flex w-full items-center gap-2 px-1.5 py-1'
                ]"
                @click="openDetails(asset)"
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
                    class="mt-0.5 block truncate text-3xs leading-3 text-muted"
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
                    class="mt-0.5 block truncate text-3xs leading-3 text-muted"
                  >
                    {{ asset.description }}
                  </span>
                  <span
                    v-if="assetView === 'list' && asset.hasConflicts"
                    data-test-id="asset-variant-conflict"
                    class="mt-0.5 block truncate text-3xs leading-3 text-warning"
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
                    @select="openDetails(asset)"
                  >
                    {{ libraryMessages.viewDetails }}
                  </ContextMenuItem>
                </MenuScrollArea>
              </ContextMenuContent>
            </ContextMenuPortal>
          </AppContextMenuRoot>
        </div>
      </div>

      <AppPlaceholder
        v-if="filteredAssets.length === 0 && project.count.value === 0"
        data-test-id="assets-empty"
        :label="panels.noLocalComponents"
        size="compact"
      >
        <template #icon>
          <icon-lucide-component class="size-4" />
        </template>
      </AppPlaceholder>
    </div>
    <ProjectPlaceBar
      v-if="project.selected.value.length > 0"
      :count="project.selected.value.length"
      :busy="project.placingAny.value"
      @place="project.placeSelected()"
      @clear="project.clearSelection()"
    />
  </section>
</template>
