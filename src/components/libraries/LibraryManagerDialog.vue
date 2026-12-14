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
import { documentBucket } from '@/app/libraries/places/bucket'
import { useLibraryManager } from '@/components/libraries/useLibraryManager'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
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
  filesAvailable,
  showAllPages,
  applying,
  visibleUpdateGroups,
  libraryUpdates,
  addLibraryFile,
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
/** The document's own place's libraries, then the community gallery's under a heading of their own. */
/**
 * The libraries Browse lists, in sections: the document's own place's, titled by where they are,
 * where library files offer Add library file… as a list in Settings offers its Add; then the
 * community gallery's. A section with nothing in it is left out, but for library files, which
 * still offer to add one.
 */
const libraryGroups = computed(() => {
  const community = service.communityLibraryIds.value
  const summaries = service.summaries.value
  const messages = libraryMessages.value
  const own = summaries.filter((library) => !community.has(library.libraryId))
  return [
    {
      id: 'own',
      ...ownSectionText(),
      addsFiles: filesAvailable.value,
      libraries: own
    },
    {
      id: 'community',
      title: messages.communityLibraries,
      description: messages.communityLibrariesDescription,
      addsFiles: false,
      libraries: summaries.filter((library) => community.has(library.libraryId))
    }
  ].filter((group) => group.libraries.length > 0 || group.addsFiles)
})

/** How the document's own libraries are titled: by the place it reaches them in. */
function ownSectionText(): { title: string; description: string } {
  const messages = libraryMessages.value
  if (filesAvailable.value) {
    return { title: messages.libraryFiles, description: messages.libraryFilesDescription }
  }
  if (service.places.workspaceOf(editor)) {
    return { title: messages.libraryInWorkspace, description: '' }
  }
  return { title: documentBucket(editor) ? messages.libraryInBucket : '', description: '' }
}
/** Where the document finds a library, under its name: a file's path, its bucket or workspace. */
function libraryPlace(libraryId: string): string {
  const location = service.locationOf(editor, libraryId)
  if (location?.kind === 'file') return location.path
  if (location?.kind === 'bucket') return libraryMessages.value.libraryInBucket
  if (location?.kind === 'cloud') return libraryMessages.value.libraryInWorkspace
  return ''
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
          <!-- Sections spaced as Settings spaces its own. -->
          <div class="flex flex-col gap-6">
            <SettingsSection v-for="group in libraryGroups" :key="group.id">
              <template v-if="group.title" #title>{{ group.title }}</template>
              <template v-if="group.description" #description>{{ group.description }}</template>
              <!-- A list's own Add, as Settings lists offer theirs: beside its title. -->
              <template v-if="group.addsFiles" #actions>
                <AppButton
                  variant="outline"
                  data-test-id="library-add-file"
                  @click="addLibraryFile"
                >
                  <template #leading><icon-lucide-plus class="size-3.5" /></template>
                  {{ libraryMessages.addLibraryFile }}
                </AppButton>
              </template>
              <div
                v-for="library in group.libraries"
                :key="library.libraryId"
                class="flex items-center gap-3 border-b border-border py-3"
              >
                <icon-lucide-library class="size-4 text-component" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-xs text-surface">{{ library.name }}</p>
                  <p
                    v-if="libraryPlace(library.libraryId)"
                    class="truncate text-3xs text-muted"
                    data-test-id="library-place"
                  >
                    {{ libraryPlace(library.libraryId) }}
                  </p>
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
              <AppPlaceholder
                v-if="group.libraries.length === 0"
                size="compact"
                :fill="false"
                :label="libraryMessages.noLibraryFiles"
              />
            </SettingsSection>
          </div>
          <AppPlaceholder
            v-if="!loading && libraryGroups.length === 0"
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
