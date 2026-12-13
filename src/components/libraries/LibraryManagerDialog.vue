<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'

import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import {
  openLibraryBrowser,
  openLibraryReview,
  openPublishLibraryDialog,
  useLibraryService
} from '@/app/libraries'
import { useLibraryManager } from '@/components/libraries/useLibraryManager'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { AppTabsContent, AppTabsList, AppTabsRoot, AppTabsTrigger } from '@/components/ui/tabs'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

const { initialSection = 'browse' } = defineProps<{
  initialSection?: 'browse' | 'updates'
}>()
const open = defineModel<boolean>({ required: true })
const editor = useEditorStore()
const service = useLibraryService()
const { isMobile } = useViewportKind()
const libraryMessages = useMessages('panels/libraries')
const browserMessages = useMessages('panels/libraries/browser')

async function browseLibrary(libraryId: string) {
  open.value = false
  await nextTick()
  openLibraryBrowser({ libraryId })
}

async function openPublish() {
  open.value = false
  await nextTick()
  openPublishLibraryDialog()
}
const {
  section,
  loading,
  ready,
  workspaceAvailable,
  showAllPages,
  applying,
  visibleUpdateGroups,
  libraryUpdates,
  setSource,
  toggleLibrary,
  preferLibrary,
  updateAsset,
  updateLibrary,
  updateAll
} = useLibraryManager(open, editor, service)
const updateCount = computed(() => visibleUpdateGroups.value.length + libraryUpdates.value.length)
watch(open, (isOpen) => {
  if (isOpen) section.value = initialSection
})
function selectSection(value: string | number) {
  if (value === 'browse' || value === 'updates') section.value = value
}
/** The chosen source's libraries, then the community gallery's under a heading of their own. */
const libraryGroups = computed(() => {
  const community = service.communityLibraryIds.value
  const summaries = service.summaries.value
  return [
    {
      id: 'source',
      community: false,
      libraries: summaries.filter((library) => !community.has(library.libraryId))
    },
    {
      id: 'community',
      community: true,
      libraries: summaries.filter((library) => community.has(library.libraryId))
    }
  ].filter((group) => group.libraries.length > 0)
})
function selectSource(value: string) {
  if (value === 'local' || value === 'storage' || value === 'cloud') void setSource(value)
}

function reviewUpdate(group: (typeof visibleUpdateGroups.value)[number]) {
  const initialInstanceId = group.instanceIds[0]
  if (!initialInstanceId) return
  openLibraryReview({
    libraryId: group.libraryId,
    assetKey: group.assetKey,
    instanceIds: group.instanceIds,
    initialInstanceId
  })
}
</script>

<template>
  <AppDialogRoot
    :open="open && ready"
    size="lg"
    height="tall"
    data-test-id="asset-libraries-dialog"
    @update:open="open = $event"
  >
    <AppDialogHeader
      :heading="libraryMessages.manageLibraries"
      :description="libraryMessages.manageLibrariesDescription"
    >
      <template #actions>
        <AppButton color="primary" variant="link" class="ms-auto" @click="openPublish">
          {{ libraryMessages.publishLibrary }}
        </AppButton>
      </template>
    </AppDialogHeader>
    <AppTabsRoot
      :model-value="section"
      :orientation="isMobile ? 'horizontal' : 'vertical'"
      @update:model-value="selectSection"
    >
      <AppTabsList :label="libraryMessages.manageLibraries">
        <AppTabsTrigger value="browse">
          <template #leading><icon-lucide-library class="size-3.5" /></template>
          {{ libraryMessages.browseLibraries }}
        </AppTabsTrigger>
        <AppTabsTrigger value="updates">
          <template #leading><icon-lucide-refresh-cw class="size-3.5" /></template>
          {{ libraryMessages.libraryUpdates }}
          <template v-if="updateCount" #trailing>
            <span class="rounded-full bg-accent px-1.5 text-3xs text-on-accent">{{
              updateCount
            }}</span>
          </template>
        </AppTabsTrigger>
      </AppTabsList>
      <AppTabsContent value="browse" as-child>
        <AppDialogBody>
          <SegmentedControl
            required
            class="mb-4"
            :model-value="service.catalogSource"
            :label="libraryMessages.browseLibraries"
            :options="[
              { value: 'local', label: libraryMessages.localLibraries },
              { value: 'storage', label: libraryMessages.storageLibraries },
              {
                value: 'cloud',
                label: libraryMessages.workspaceLibraries,
                disabled: !workspaceAvailable
              }
            ]"
            @update:model-value="selectSource"
          />
          <section
            v-for="group in libraryGroups"
            :key="group.id"
            :aria-labelledby="group.community ? 'community-libraries-heading' : undefined"
          >
            <template v-if="group.community">
              <h3 id="community-libraries-heading" class="mt-4 text-xs font-semibold text-surface">
                {{ libraryMessages.communityLibraries }}
              </h3>
              <p class="mb-1 text-3xs text-muted">
                {{ libraryMessages.communityLibrariesDescription }}
              </p>
            </template>
            <div
              v-for="library in group.libraries"
              :key="library.libraryId"
              class="flex items-center gap-3 border-b border-border py-3"
            >
              <icon-lucide-library class="size-4 text-component" />
              <div class="min-w-0 flex-1">
                <p class="truncate text-xs text-surface">{{ library.name }}</p>
                <p class="text-3xs text-muted">
                  {{ libraryMessages.libraryAssetCount(library.assetCount) }}
                  <template v-if="library.license">
                    · {{ libraryMessages.libraryLicense({ license: library.license }) }}
                  </template>
                </p>
              </div>
              <IconButton
                :label="browserMessages.browseLibrary"
                data-test-id="library-browse"
                @click="browseLibrary(library.libraryId)"
              >
                <icon-lucide-square-arrow-out-up-right class="size-4" />
              </IconButton>
              <IconButton
                v-if="editor.graph.enabledLibraries.get(library.libraryId)?.enabled"
                :label="libraryMessages.preferLibrary"
                @click="preferLibrary(library.libraryId)"
              >
                <icon-lucide-star class="size-4" />
              </IconButton>
              <AppButton variant="outline" @click="toggleLibrary(library.libraryId)">
                {{
                  editor.graph.enabledLibraries.get(library.libraryId)?.enabled
                    ? libraryMessages.disableLibrary
                    : libraryMessages.enableLibrary
                }}
              </AppButton>
            </div>
          </section>
          <AppPlaceholder
            v-if="!loading && service.summaries.value.length === 0"
            :label="libraryMessages.noLibraries"
            size="compact"
          />
        </AppDialogBody>
      </AppTabsContent>
      <AppTabsContent value="updates" class="flex flex-col overflow-hidden">
        <AppDialogBody>
          <h3 class="mb-3 text-sm font-semibold text-surface">
            {{ libraryMessages.libraryUpdates }}
          </h3>
          <div
            v-for="asset in visibleUpdateGroups"
            :key="`${asset.libraryId}:${asset.assetKey}`"
            class="flex items-center gap-3 border-b border-border py-3"
          >
            <icon-lucide-component class="size-4 text-component" />
            <div class="min-w-0 flex-1">
              <button type="button" class="block w-full text-start" @click="reviewUpdate(asset)">
                <p class="truncate text-xs text-surface">{{ asset.name }}</p>
                <p data-test-id="library-update-instance-count" class="text-3xs text-muted">
                  {{ libraryMessages.libraryInstanceCount({ count: asset.instanceIds.length }) }}
                </p>
              </button>
            </div>
            <AppButton variant="outline" :disabled="applying !== null" @click="updateAsset(asset)">
              {{ libraryMessages.updateLibraryAsset }}
            </AppButton>
          </div>
          <div
            v-for="update in libraryUpdates"
            :key="`library:${update.libraryId}`"
            data-test-id="library-update-library"
            class="flex items-center gap-3 border-b border-border py-3"
          >
            <icon-lucide-library class="size-4 text-muted" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-xs text-surface">{{ update.name }}</p>
              <p class="text-3xs text-muted">
                {{ libraryMessages.libraryChangeCount({ count: update.changeCount }) }}
              </p>
            </div>
            <AppButton
              variant="outline"
              :disabled="applying !== null"
              @click="updateLibrary(update)"
            >
              {{ libraryMessages.updateLibraryAsset }}
            </AppButton>
          </div>
          <AppPlaceholder
            v-if="updateCount === 0"
            :label="libraryMessages.noLibraryUpdates"
            size="compact"
          />
        </AppDialogBody>
        <AppDialogFooter>
          <template #start>
            <AppSwitch v-model="showAllPages" :label="libraryMessages.showUpdatesForAllPages" />
          </template>
          <AppButton
            color="primary"
            variant="solid"
            :disabled="updateCount === 0 || applying !== null"
            @click="updateAll"
          >
            {{ libraryMessages.updateAll }}
          </AppButton>
        </AppDialogFooter>
      </AppTabsContent>
    </AppTabsRoot>
  </AppDialogRoot>
</template>
