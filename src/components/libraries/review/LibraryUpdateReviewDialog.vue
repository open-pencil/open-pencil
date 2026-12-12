<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed, ref, shallowRef, watch } from 'vue'

import { createLibraryUpdatePreview, type LibraryUpdatePreview } from '@open-pencil/core/library'
import { errorMessage } from '@open-pencil/std/errors'
import { focusStyles } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { closeLibraryReview, libraryReviewRequest, useLibraryService } from '@/app/libraries'
import { toast } from '@/app/shell/ui'
import LibraryComparisonPreview from '@/components/libraries/review/LibraryComparisonPreview.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import {
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot,
  useDialogUI
} from '@/components/ui/dialog'
import { useHeldContent } from '@/components/ui/overlay/held'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import type { SegmentedControlOption } from '@/components/ui/select/SegmentedControl.vue'

type ReviewMode = 'side-by-side' | 'overlay'

const editor = useEditorStore()
const dialog = useDialogUI()
const service = useLibraryService()
const libraryMessages = useMessages('panels/libraries')
const preview = shallowRef<LibraryUpdatePreview | null>(null)
const instanceIndex = ref(0)
const mode = ref<ReviewMode>('side-by-side')
const opacity = ref([50])
const loading = ref(false)
const applying = ref(false)
interface ReviewOrigin {
  pageId: string
  selectedIds: string[]
  panX: number
  panY: number
  zoom: number
}
let origin: ReviewOrigin | null = null
let accepted = false
let requestId = 0
/** The canvas move toward the reviewed instance, which restoring the origin waits for. */
let focusing: Promise<void> | null = null
const operationFailed = (cause: unknown) =>
  notificationMessages.get().operationFailed({
    error: errorMessage(cause)
  })
const open = computed({
  get: () => libraryReviewRequest.value !== null,
  set: (value) => {
    if (!value) closeLibraryReview()
  }
})
const modeOptions = computed((): SegmentedControlOption<ReviewMode>[] => [
  { value: 'side-by-side', label: libraryMessages.value.sideBySide },
  { value: 'overlay', label: libraryMessages.value.overlay }
])
function setOpacity(value: number[] | undefined) {
  if (value) opacity.value = value
}
// Closing clears the request; the dialog keeps reviewing it while it animates closed.
const request = useHeldContent(libraryReviewRequest)
const currentInstanceId = computed(() => request.value?.instanceIds[instanceIndex.value] ?? null)

function pageIdForNode(nodeId: string): string | null {
  let node = editor.graph.getNode(nodeId)
  while (node?.parentId) {
    const parent = editor.graph.getNode(node.parentId)
    if (parent?.type === 'CANVAS') return parent.id
    node = parent
  }
  return null
}

async function focusCurrentInstance(currentRequest: number) {
  const instanceId = currentInstanceId.value
  if (!instanceId) return
  const pageId = pageIdForNode(instanceId)
  if (pageId && pageId !== editor.state.currentPageId) await editor.switchPage(pageId)
  if (currentRequest !== requestId) return
  editor.select([instanceId])
  editor.zoomToSelection()
}

async function loadPreview() {
  const value = request.value
  const instanceId = currentInstanceId.value
  if (!value || !instanceId) return
  const currentRequest = ++requestId
  loading.value = true
  try {
    const revision = await service.getRevision(value.libraryId)
    const next = createLibraryUpdatePreview(editor.graph, instanceId, revision)
    if (currentRequest === requestId) {
      preview.value = next
      focusing = focusCurrentInstance(currentRequest)
      await focusing
    }
  } catch (cause) {
    if (currentRequest === requestId) toast.error(operationFailed(cause))
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

async function restoreOrigin() {
  const value = origin
  origin = null
  if (!value || accepted) return
  // A page switch already under way lands first, then the origin replaces it.
  await focusing?.catch(() => undefined)
  // A review opened meanwhile owns the canvas now.
  if (libraryReviewRequest.value) return
  if (editor.state.currentPageId !== value.pageId) await editor.switchPage(value.pageId)
  if (libraryReviewRequest.value) return
  editor.select(value.selectedIds)
  editor.state.panX = value.panX
  editor.state.panY = value.panY
  editor.state.zoom = value.zoom
  editor.requestRepaint()
}

async function updateInstance() {
  const id = currentInstanceId.value
  if (!id || applying.value) return
  applying.value = true
  try {
    await service.applyInstanceUpdate(editor, id)
    accepted = true
    closeLibraryReview()
  } catch (cause) {
    toast.error(operationFailed(cause))
  } finally {
    applying.value = false
  }
}

async function updateAll() {
  const value = request.value
  if (!value || applying.value) return
  applying.value = true
  try {
    await service.applyInstanceIdsUpdate(
      editor,
      value.libraryId,
      value.assetKey,
      value.instanceIds,
      `Update all ${preview.value?.graph.getNode(preview.value.updatedNodeId)?.name ?? value.assetKey} instances`
    )
    accepted = true
    closeLibraryReview()
  } catch (cause) {
    toast.error(operationFailed(cause))
    applying.value = false
  }
}

// The live request, not the held one, which stays set while the dialog animates closed.
watch(libraryReviewRequest, (value, previous) => {
  if (!value) {
    // A preview still loading must not move the canvas away from where it is restored to. Its
    // loading message stays while the dialog animates closed; the next review loads afresh.
    requestId++
    if (previous) void restoreOrigin()
    return
  }
  origin = {
    pageId: editor.state.currentPageId,
    selectedIds: [...editor.state.selectedIds],
    panX: editor.state.panX,
    panY: editor.state.panY,
    zoom: editor.state.zoom
  }
  accepted = false
  applying.value = false
  instanceIndex.value = Math.max(0, value.instanceIds.indexOf(value.initialInstanceId))
  mode.value = 'side-by-side'
  opacity.value = [50]
  preview.value = null
})
watch([request, currentInstanceId], () => void loadPreview(), { immediate: true })
</script>

<template>
  <AppDialogRoot v-model:open="open" size="xl" height="full" data-test-id="library-update-review">
    <AppDialogHeader
      :heading="libraryMessages.reviewLibraryUpdate"
      :description="libraryMessages.reviewLibraryUpdateDescription"
    />
    <div
      v-if="request"
      :class="[
        dialog.pane,
        'border-b border-border px-4 py-3 text-center text-sm font-medium text-surface'
      ]"
    >
      {{
        preview?.graph.getNode(preview.updatedNodeId)?.name ?? libraryMessages.reviewLibraryUpdate
      }}
    </div>
    <div
      v-if="preview?.fallback"
      role="status"
      :class="[
        dialog.pane,
        'border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs text-warning'
      ]"
    >
      {{ libraryMessages.libraryVariantFallbackWarning }}
    </div>
    <div
      v-if="preview"
      :class="[
        dialog.pane,
        'relative grid min-h-0 flex-1 bg-canvas',
        mode === 'side-by-side' ? 'grid-cols-2' : 'grid-cols-1'
      ]"
    >
      <section class="flex min-h-0 flex-col border-e border-border p-4">
        <h3 class="text-xs font-semibold text-surface">{{ libraryMessages.currentVersion }}</h3>
        <div class="flex flex-1 items-center justify-center">
          <LibraryComparisonPreview
            :graph="preview.graph"
            :node-id="preview.currentNodeId"
            :alt="libraryMessages.currentVersion"
          />
        </div>
      </section>
      <section
        class="flex min-h-0 flex-col p-4"
        :class="mode === 'overlay' ? 'absolute inset-0' : ''"
        :style="mode === 'overlay' ? { opacity: opacity[0] / 100 } : undefined"
      >
        <h3 class="text-xs font-semibold text-surface">{{ libraryMessages.updatedVersion }}</h3>
        <div class="flex flex-1 items-center justify-center">
          <LibraryComparisonPreview
            :graph="preview.graph"
            :node-id="preview.updatedNodeId"
            :alt="libraryMessages.updatedVersion"
          />
        </div>
      </section>
      <div class="absolute bottom-3 inset-s-3 flex items-center gap-3 rounded bg-panel p-1 shadow">
        <SegmentedControl
          v-model="mode"
          :options="modeOptions"
          :label="libraryMessages.comparisonMode"
          :ui="{ root: 'w-52' }"
        />
        <SliderRoot
          v-if="mode === 'overlay'"
          :model-value="opacity"
          :min="0"
          :max="100"
          :step="1"
          :aria-label="libraryMessages.overlayOpacity"
          class="relative flex w-32 touch-none items-center"
          @update:model-value="setOpacity"
        >
          <SliderTrack class="relative h-1.5 grow overflow-hidden rounded-full bg-hover">
            <SliderRange class="absolute h-full bg-accent" />
          </SliderTrack>
          <SliderThumb
            :class="[
              'block size-3.5 rounded-full border border-accent bg-panel shadow',
              focusStyles.ringStrong
            ]"
          />
        </SliderRoot>
        <span v-if="mode === 'overlay'" class="w-8 text-end text-3xs text-muted">
          {{ opacity[0] }}%
        </span>
      </div>
    </div>
    <div v-else class="flex min-h-0 flex-1 items-center justify-center text-xs text-muted">
      {{ loading ? libraryMessages.loadingUpdatePreview : libraryMessages.noLibraryUpdates }}
    </div>
    <AppDialogFooter>
      <template #start>
        <div class="flex items-center gap-2 text-xs text-muted">
          <IconButton
            :label="libraryMessages.previousLibraryInstance"
            :disabled="applying || instanceIndex === 0"
            @click="instanceIndex--"
          >
            <icon-lucide-chevron-left data-direction="reading" class="size-4" />
          </IconButton>
          <IconButton
            :label="libraryMessages.nextLibraryInstance"
            :disabled="applying || !request || instanceIndex >= request.instanceIds.length - 1"
            @click="instanceIndex++"
          >
            <icon-lucide-chevron-right data-direction="reading" class="size-4" />
          </IconButton>
          {{
            libraryMessages.libraryInstancePosition({
              current: instanceIndex + 1,
              total: request?.instanceIds.length ?? 0
            })
          }}
        </div>
      </template>
      <AppButton variant="outline" :disabled="applying" @click="updateInstance">
        {{ libraryMessages.updateInstance }}
      </AppButton>
      <AppButton color="primary" variant="solid" :disabled="applying" @click="updateAll">
        {{ libraryMessages.updateAll }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
