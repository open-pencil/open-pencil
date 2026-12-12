<script setup lang="ts">
import { DialogTitle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { useLibraryService } from '@/app/libraries'
import { openExternalLink } from '@/app/shell/ui'
import { nodeIcon } from '@/components/icons'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogClose, AppDialogFooter, AppDialogRoot } from '@/components/ui/dialog'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import inspectorTheme from '@/theme/variables/inspector'
import panelTheme from '@/theme/variables/panel'

import LibraryBrowserProperties from './LibraryBrowserProperties.vue'
import LibraryBrowserSidebar from './LibraryBrowserSidebar.vue'
import LibraryBrowserStage from './LibraryBrowserStage.vue'
import { useLibraryBrowser } from './useLibraryBrowser'

const editor = useEditorStore()
const service = useLibraryService()
const messages = useMessages('panels/libraries/browser')
const panels = useMessages('panels')
const common = useMessages('common')
const panel = tv(panelTheme)()
const inspector = tv(inspectorTheme)()
const {
  open,
  libraryId,
  libraries,
  fileComponentCount,
  source,
  tree,
  query,
  stage,
  loading,
  selectedId,
  playground,
  stageColor,
  matrix,
  variants,
  inserting,
  selectLibrary,
  chooseVariant,
  reset,
  insert,
  goToMainComponent
} = useLibraryBrowser(editor, service)

const stageOptions = computed(() => [
  { value: 'playground', label: messages.value.playground },
  { value: 'variants', label: messages.value.variants }
])
const root = computed(() => playground.value?.root ?? null)
const hasProperties = computed(() => {
  const current = playground.value
  if (!current) return false
  // A variant switch can bring other properties; the private editor's version marks it.
  void current.editor.state.sceneVersion
  return current.editor
    .getInstanceComponentPropertyDefinitions(current.preview.instanceId)
    .some((definition) => definition.type !== 'SLOT')
})
const emptyLabel = computed(() => {
  if (loading.value) return messages.value.loadingLibrary
  return query.value.trim() ? messages.value.noMatchingComponents : messages.value.noComponents
})
</script>

<template>
  <AppDialogRoot
    v-model:open="open"
    size="xl"
    height="full"
    data-test-id="library-browser"
    :aria-describedby="undefined"
  >
    <DialogTitle class="sr-only">{{ messages.title }}</DialogTitle>
    <div :class="panel.root()">
      <div :class="panel.toolbar()">
        <SegmentedControl
          v-if="variants.length > 0"
          v-model="stage"
          data-test-id="library-browser-stage"
          :options="stageOptions"
          :label="messages.stage"
          :ui="{ root: 'w-44' }"
        />
        <span class="flex-1" />
        <AppInput
          v-model="query"
          type="search"
          size="sm"
          class="w-48"
          data-test-id="library-browser-search"
          :placeholder="common.search"
          :aria-label="common.search"
        />
        <AppDialogClose :ariaLabel="common.close" />
      </div>

      <div :class="panel.body()">
        <LibraryBrowserSidebar
          v-model:selected-id="selectedId"
          :libraries="libraries"
          :file-count="fileComponentCount"
          :library-id="libraryId"
          :pages="tree"
          @select-library="selectLibrary"
        />

        <main class="flex min-w-0 flex-1 flex-col bg-canvas">
          <LibraryBrowserStage
            v-if="playground"
            :playground="playground"
            :stage="stage"
            :matrix="matrix"
            :variants="variants"
            :color="stageColor"
            @choose-variant="chooseVariant"
          />
          <AppPlaceholder
            v-else
            data-test-id="library-browser-empty"
            :label="emptyLabel"
            class="flex-1"
          >
            <template #icon>
              <icon-lucide-loader-2
                v-if="loading || !source"
                class="size-5 animate-spin motion-reduce:animate-none"
              />
              <icon-lucide-component v-else class="size-5" />
            </template>
          </AppPlaceholder>
        </main>

        <aside v-if="playground && root" :class="inspector.root()">
          <section :class="inspector.section()">
            <div class="flex min-w-0 items-center gap-2">
              <component :is="nodeIcon(root)" class="size-4 shrink-0 text-component" />
              <div class="min-w-0">
                <h2
                  data-test-id="library-browser-name"
                  class="truncate text-sm font-semibold text-surface"
                >
                  {{ root.name }}
                </h2>
                <p class="text-2xs text-muted">
                  {{ root.type === 'COMPONENT_SET' ? panels.componentSet : panels.component }}
                  <span v-if="root.type === 'COMPONENT_SET'">
                    · {{ messages.variantCount(root.childIds.length) }}
                  </span>
                </p>
              </div>
            </div>
            <p
              v-if="root.symbolDescription"
              data-test-id="library-browser-description"
              class="text-xs leading-5 text-surface"
            >
              {{ root.symbolDescription }}
            </p>
          </section>

          <section v-if="hasProperties" :class="inspector.section()">
            <div class="flex items-center justify-between">
              <h3 :class="inspector.title()">{{ panels.properties }}</h3>
              <IconButton
                :label="messages.resetProperties"
                data-test-id="library-browser-reset"
                @click="reset"
              >
                <icon-lucide-rotate-ccw class="size-3.5" />
              </IconButton>
            </div>
            <LibraryBrowserProperties
              :key="playground.key"
              :editor="playground.editor"
              :instance-id="playground.preview.instanceId"
            />
          </section>

          <section v-if="root.symbolLinks.length > 0" :class="inspector.section()">
            <h3 :class="inspector.title()">{{ panels.documentation }}</h3>
            <AppButton
              v-for="link in root.symbolLinks"
              :key="link.uri"
              color="primary"
              variant="link"
              size="xs"
              class="justify-start"
              data-test-id="library-browser-docs"
              @click="openExternalLink(link.uri)"
            >
              <icon-lucide-book-open class="size-3" />
              {{ link.displayName || panels.openDocs }}
            </AppButton>
          </section>
        </aside>
      </div>
    </div>
    <AppDialogFooter>
      <template v-if="libraryId === null && root" #start>
        <AppButton variant="ghost" data-test-id="library-browser-main" @click="goToMainComponent">
          {{ panels.goToMainComponent }}
        </AppButton>
      </template>
      <AppButton
        color="primary"
        variant="solid"
        data-test-id="library-browser-insert"
        :disabled="!playground || inserting"
        @click="insert"
      >
        {{ panels.insertInstance }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
