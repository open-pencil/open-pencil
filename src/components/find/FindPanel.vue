<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { findPanelTheme } from '@/theme/find'

import FindMatchRow from './FindMatchRow.vue'
import FindOptionsMenu from './FindOptionsMenu.vue'
import { useFindList } from './useFindList'

const messages = useMessages('find')
const common = useMessages('common')
const styles = tv(findPanelTheme)()
const field = useTemplateRef('field')
const replacementField = useTemplateRef('replacement')

const { find } = useEditorStore()
const { options, matches, searchedQuery, index, inReplace, loadingPages } = find
const { list, containerProps, wrapperProps } = useFindList()

const scopeModel = computed({
  get: () => options.scope,
  set: (value: string) => {
    if (value === 'page' || value === 'document') options.scope = value
  }
})
const scopeOptions = computed(() => [
  { value: 'page', label: messages.value.scopePage },
  { value: 'document', label: messages.value.scopeDocument }
])

const empty = computed(() => matches.value.length === 0)
const noMatches = computed(() => empty.value && searchedQuery.value !== '' && !loadingPages.value)
const status = computed(() => {
  if (loadingPages.value) return messages.value.loading
  if (noMatches.value) return messages.value.noMatches
  if (empty.value) return ''
  return messages.value.count({ current: index.value + 1, total: matches.value.length })
})

watch(
  find.focusRequest,
  async () => {
    await nextTick()
    field.value?.focus()
    field.value?.select()
  },
  { immediate: true }
)

async function replaceAll() {
  const count = await find.replaceAll()
  if (count !== null) toast.info(messages.value.replaced({ count }))
}
</script>

<template>
  <section
    data-test-id="find-panel"
    role="search"
    :aria-label="messages.title"
    :class="styles.root()"
    @keydown.escape.stop.prevent="find.close()"
  >
    <div :class="styles.toolbar()">
      <div :class="styles.toolbarRow()">
        <AppInput
          ref="field"
          v-model="options.query"
          type="search"
          size="sm"
          class="min-w-0 flex-1"
          :aria-label="messages.find"
          :placeholder="messages.find"
          @enter="(event) => find.step(event.shiftKey ? -1 : 1)"
        >
          <template #leading><icon-lucide-search class="size-3.5" /></template>
        </AppInput>
        <FindOptionsMenu @replace-shown="replacementField?.focus()" />
        <IconButton :label="common.close" @click="find.close()">
          <icon-lucide-x class="size-3.5" />
        </IconButton>
      </div>

      <div v-if="inReplace" :class="styles.toolbarRow()">
        <AppInput
          ref="replacement"
          v-model="options.replacement"
          size="sm"
          class="min-w-0 flex-1"
          :aria-label="messages.replaceWith"
          :placeholder="messages.replaceWith"
          @enter="find.replaceCurrent()"
        >
          <template #leading>
            <icon-lucide-arrow-right data-direction="reading" class="size-3.5" />
          </template>
        </AppInput>
        <IconButton
          :label="messages.replace"
          :disabled="empty || loadingPages"
          @click="find.replaceCurrent()"
        >
          <icon-lucide-replace class="size-3.5" />
        </IconButton>
        <IconButton
          :label="messages.replaceAll"
          :disabled="empty || loadingPages"
          @click="replaceAll"
        >
          <icon-lucide-replace-all class="size-3.5" />
        </IconButton>
      </div>

      <SegmentedControl v-model="scopeModel" :options="scopeOptions" :label="messages.scope" />
      <div :class="styles.toolbarRow()">
        <!-- Announced from here; the list's own placeholder shows it. -->
        <span :class="styles.status()" role="status">
          <span :class="{ 'sr-only': noMatches }">{{ status }}</span>
        </span>
        <IconButton :label="messages.previous" :disabled="empty" @click="find.step(-1)">
          <icon-lucide-chevron-up class="size-3.5" />
        </IconButton>
        <IconButton :label="messages.next" :disabled="empty" @click="find.step(1)">
          <icon-lucide-chevron-down class="size-3.5" />
        </IconButton>
      </div>
    </div>

    <AppPlaceholder
      v-if="noMatches"
      size="compact"
      :fill="false"
      :label="messages.noMatches"
      aria-hidden="true"
    />
    <div v-show="!noMatches" v-bind="containerProps" :class="styles.list()">
      <ul v-bind="wrapperProps">
        <li v-for="{ data: row } in list" :key="row.key">
          <div v-if="row.kind === 'page'" :class="styles.page()">{{ row.name }}</div>
          <FindMatchRow
            v-else
            :match="row.match"
            :tall="row.tall"
            :current="row.index === index"
            @open="find.goTo(row.index)"
          />
        </li>
      </ul>
    </div>
  </section>
</template>
