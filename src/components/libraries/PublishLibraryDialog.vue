<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'

import type { LibraryAssetChange } from '@open-pencil/core/library'
import {
  ensureLibraryAssetKeys,
  publishableLibraryAssets,
  readSourceLibraryPublication
} from '@open-pencil/core/library'
import { useMessages } from '@open-pencil/vue/i18n'

import { followWorkspaceLibraries } from '@/app/cloud/integration'
import { useEditorStore } from '@/app/editor/active-store'
import { publishLibraryDialogOpen, useLibraryService } from '@/app/libraries'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot,
  useDialogUI
} from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'

const editor = useEditorStore()
const dialog = useDialogUI()
const service = useLibraryService()
const libraryMessages = useMessages('panels/libraries')
const libraryId = ref('')
const libraryName = ref('')
const description = ref('')
const query = ref('')
const publishing = ref(false)
const loading = ref(false)
const error = ref('')
const changes = ref<LibraryAssetChange[]>([])
const selectedKeys = ref(new Set<string>())
const changeLabels = computed(() => ({
  added: libraryMessages.value.libraryChangeAdded,
  modified: libraryMessages.value.libraryChangeModified,
  renamed: libraryMessages.value.libraryChangeRenamed,
  removed: libraryMessages.value.libraryChangeRemoved
}))
const publication = computed(() => readSourceLibraryPublication(editor.graph))
/** The library this file publishes, once checked against the catalog; its ID can't change. */
const ownPublication = shallowRef<ReturnType<typeof readSourceLibraryPublication>>(null)
/** The file holds the ID of a library another file publishes, as a copy of that file does. */
const idTaken = ref(false)
const destinationLabel = computed(
  () =>
    ({
      local: libraryMessages.value.localLibraries,
      storage: libraryMessages.value.storageLibraries,
      cloud: libraryMessages.value.workspaceLibraries
    })[service.catalogSource]
)
const visibleChanges = computed(() => {
  const normalized = query.value.trim().toLowerCase()
  return normalized
    ? changes.value.filter((change) => change.asset.name.toLowerCase().includes(normalized))
    : changes.value
})
const selectionState = computed<boolean | 'indeterminate'>(() => {
  const visibleKeys = visibleChanges.value.map((change) => change.asset.key)
  const selectedVisible = visibleKeys.filter((key) => selectedKeys.value.has(key)).length
  if (selectedVisible === 0) return false
  return selectedVisible === visibleKeys.length ? true : 'indeterminate'
})

/** Counts openings, so a read from one the dialog was reopened past changes nothing. */
let opening = 0

watch(publishLibraryDialogOpen, async (open) => {
  if (!open) return
  const request = ++opening
  // Publishing to a workspace goes to the document open now, whichever tab chose Workspace.
  followWorkspaceLibraries(editor, service)
  error.value = ''
  query.value = ''
  // A read that fails shows no rows, so nothing from an earlier opening can be published.
  changes.value = []
  selectedKeys.value = new Set()
  loading.value = true
  const recorded = publication.value
  libraryId.value = recorded?.libraryId ?? libraryId.value
  libraryName.value = recorded?.name ?? editor.graph.getNode(editor.graph.rootId)?.name ?? ''
  idTaken.value = false
  try {
    const discovered = recorded ? await service.discoverPublicationChanges(editor) : null
    if (request !== opening) return
    ownPublication.value = discovered?.publication ?? null
    if (discovered?.publication) {
      // The file publishes this library, so its ID is the recorded one, whatever was typed.
      libraryId.value = discovered.publication.libraryId
      changes.value = discovered.changes
    } else {
      // A copy of a library's file holds that library's ID, which another file publishes.
      if (recorded) {
        idTaken.value = true
        libraryId.value = ''
      }
      ensureLibraryAssetKeys(editor.graph)
      changes.value = publishableLibraryAssets(editor.graph).map((asset) => ({
        kind: 'added' as const,
        asset: { ...asset, contentHash: '' }
      }))
    }
    selectedKeys.value = new Set(changes.value.map((change) => change.asset.key))
  } catch (cause) {
    if (request !== opening) return
    error.value =
      cause instanceof Error ? cause.message : libraryMessages.value.libraryPublishFailed
  } finally {
    if (request === opening) loading.value = false
  }
})

function toggleAll(value: boolean) {
  const visibleKeys = visibleChanges.value.map((change) => change.asset.key)
  const next = new Set(selectedKeys.value)
  for (const key of visibleKeys) {
    if (value) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
}

function toggleAsset(key: string, value: boolean) {
  const next = new Set(selectedKeys.value)
  if (value) next.add(key)
  else next.delete(key)
  selectedKeys.value = next
}

async function publish() {
  const id = libraryId.value.trim()
  const name = libraryName.value.trim()
  if (!id || !name || selectedKeys.value.size === 0 || publishing.value) return
  publishing.value = true
  error.value = ''
  try {
    await service.publishSelected(editor, {
      libraryId: id,
      name,
      description: description.value,
      selectedAssetKeys: selectedKeys.value
    })
    publishLibraryDialogOpen.value = false
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : libraryMessages.value.libraryPublishFailed
  } finally {
    publishing.value = false
  }
}
</script>

<template>
  <AppDialogRoot v-model:open="publishLibraryDialogOpen" size="md" height="tall">
    <AppDialogHeader
      :heading="libraryMessages.publishLibrary"
      :description="libraryMessages.publishLibraryHelp"
    />
    <form
      :class="[dialog.pane, 'flex min-h-0 flex-1 flex-col gap-3 px-4 py-4']"
      @submit.prevent="publish"
    >
      <div class="grid grid-cols-2 gap-3">
        <label class="flex flex-col gap-1.5 text-xs text-muted">
          {{ libraryMessages.libraryId }}
          <AppInput
            v-model="libraryId"
            required
            size="md"
            :disabled="loading || !!ownPublication"
          />
          <span v-if="idTaken">{{ libraryMessages.libraryIdTaken }}</span>
        </label>
        <label class="flex flex-col gap-1.5 text-xs text-muted">
          {{ libraryMessages.libraryName }}
          <AppInput v-model="libraryName" required size="md" />
        </label>
      </div>
      <AppInput
        v-model="query"
        type="search"
        size="md"
        :placeholder="libraryMessages.searchLibraryChanges"
      />
      <label class="flex flex-col gap-1.5 text-xs text-muted">
        {{ libraryMessages.revisionDescription }}
        <AppTextarea v-model="description" :rows="2" />
      </label>
      <div
        class="flex items-center justify-between rounded-lg border border-border bg-input px-3 py-2 text-xs"
      >
        <span class="text-muted">{{ libraryMessages.libraryDestination }}</span>
        <span>{{ destinationLabel }}</span>
      </div>
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
        <div class="flex items-center gap-2 border-b border-border px-3 py-2 text-xs font-medium">
          <AppCheckbox
            :model-value="selectionState"
            :ariaLabel="libraryMessages.libraryChanges"
            @update:model-value="toggleAll"
          />
          <span>{{ libraryMessages.libraryChanges }}</span>
          <span class="ms-auto text-muted">{{ selectedKeys.size }}/{{ changes.length }}</span>
        </div>
        <div v-if="loading" class="px-3 py-6 text-center text-xs text-muted">
          {{ libraryMessages.loading }}
        </div>
        <AppPlaceholder
          v-else-if="changes.length === 0"
          :label="libraryMessages.noLibraryAssetChanges"
          size="compact"
        >
          <template #icon><icon-lucide-package-check /></template>
        </AppPlaceholder>
        <AppPlaceholder
          v-else-if="visibleChanges.length === 0"
          :label="libraryMessages.noLibraryChangesFound"
          size="compact"
        >
          <template #icon><icon-lucide-search-x /></template>
        </AppPlaceholder>
        <div v-else class="min-h-0 overflow-y-auto">
          <label
            v-for="change in visibleChanges"
            :key="change.asset.key"
            class="flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0"
          >
            <AppCheckbox
              :model-value="selectedKeys.has(change.asset.key)"
              :ariaLabel="change.asset.name"
              @update:model-value="(value) => toggleAsset(change.asset.key, value)"
            />
            <div
              class="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-canvas text-muted"
            >
              <icon-lucide-layout-template
                v-if="change.asset.type === 'COMPONENT_SET'"
                class="size-4"
              />
              <icon-lucide-palette v-else-if="change.asset.type === 'STYLE'" class="size-4" />
              <icon-lucide-braces
                v-else-if="change.asset.type === 'VARIABLE_COLLECTION'"
                class="size-4"
              />
              <icon-lucide-component v-else class="size-4" />
            </div>
            <span class="min-w-0 flex-1 truncate text-xs">{{ change.asset.name }}</span>
            <span class="text-3xs text-muted">{{ changeLabels[change.kind] }}</span>
          </label>
        </div>
      </div>
      <p v-if="error" role="alert" class="text-xs text-error">{{ error }}</p>
    </form>
    <AppDialogFooter>
      <AppButton size="md" @click="publishLibraryDialogOpen = false">
        {{ libraryMessages.cancel }}
      </AppButton>
      <AppButton
        size="md"
        color="primary"
        variant="solid"
        :disabled="
          publishing ||
          loading ||
          selectedKeys.size === 0 ||
          !libraryId.trim() ||
          !libraryName.trim()
        "
        @click="publish"
      >
        {{ publishing ? libraryMessages.publishingLibrary : libraryMessages.publishLibrary }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
