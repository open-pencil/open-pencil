<script setup lang="ts">
import { groupBy } from 'es-toolkit'
import { basename } from 'pathe'
import { computed, ref, watchEffect } from 'vue'

import type { ProjectComponent } from '@open-pencil/code-components/schema'
import { codeComponentName } from '@open-pencil/scene-graph/code-components'
import { focusStyles } from '@open-pencil/theme'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { addProjectComponents } from '@/app/code/components/add'
import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { dragProjectComponents } from '@/app/code/components/drag'
import { useProjectComponents } from '@/app/code/components/project'
import { useEditorStore } from '@/app/editor/active-store'
import ProjectComponentRow from '@/components/assets-panel/ProjectComponentRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'

/**
 * The components of the project whose dev server the settings name, under the server's address,
 * those a module exports together folded under its file. A click places one in the view, a drag
 * where it is dropped; several are selected with their checkboxes, or with Cmd or Ctrl and
 * Shift, and placed together.
 */
const { query } = defineProps<{ query: string }>()
const emit = defineEmits<{ count: [count: number] }>()

const editor = useEditorStore()
const { locale } = useLocale()
const messages = useMessages('panels/libraries/project-components')
const components = useProjectComponents()

interface Listed extends ProjectComponent {
  name: string
  key: string
}
interface ListedModule {
  module: string
  label: string
  components: Listed[]
}

const searching = computed(() => query.trim() !== '')
const shown = computed(() => {
  const normalized = query.trim().toLowerCase()
  return components.value
    .map((component) => ({
      ...component,
      name: codeComponentName(component),
      key: `${component.module}\0${component.export ?? ''}`
    }))
    .filter((component) => component.name.toLowerCase().includes(normalized))
})
watchEffect(() => emit('count', shown.value.length))

/** How many components each module exports, whatever the search shows of them. */
const exported = computed(() => groupBy(components.value, (component) => component.module))
const modules = computed((): ListedModule[] =>
  Object.entries(groupBy(shown.value, (component) => component.module))
    .map(([module, listed]) => ({
      module,
      label: exported.value[module].length > 1 ? basename(module) : listed[0].name,
      components: listed.toSorted((a, b) => a.name.localeCompare(b.name, locale.value))
    }))
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label, locale.value) ||
        a.module.localeCompare(b.module, locale.value)
    )
)

/** The modules unfolded by hand; a search unfolds each it finds something in. */
const unfolded = ref(new Set<string>())
const isFolder = ({ module }: ListedModule) => exported.value[module].length > 1
const isOpen = ({ module }: ListedModule) => searching.value || unfolded.value.has(module)
function toggleModule(module: string) {
  if (!unfolded.value.delete(module)) unfolded.value.add(module)
}

/** The rows in view, in their order, which a Shift-click selects a range of. */
const rows = computed(() =>
  modules.value.flatMap((each) => (!isFolder(each) || isOpen(each) ? each.components : []))
)

const selectedKeys = ref(new Set<string>())
/** Those selected that the project still offers, in the order they are listed. */
const selected = computed(() =>
  modules.value.flatMap((each) =>
    each.components.filter((component) => selectedKeys.value.has(component.key))
  )
)
/** Where a Shift-click range starts: the row last clicked without Shift. */
const anchor = ref<string | null>(null)

function toggle(key: string) {
  anchor.value = key
  if (!selectedKeys.value.delete(key)) selectedKeys.value.add(key)
}

function selectTo(key: string) {
  const from = rows.value.findIndex((row) => row.key === anchor.value)
  const to = rows.value.findIndex((row) => row.key === key)
  if (from === -1) toggle(key)
  else {
    const range = rows.value.slice(Math.min(from, to), Math.max(from, to) + 1)
    for (const row of range) selectedKeys.value.add(row.key)
  }
}

/** The components being placed, by key. */
const placing = ref(new Set<string>())

async function place(listed: readonly Listed[]) {
  if (placing.value.size > 0) return
  placing.value = new Set(listed.map((component) => component.key))
  try {
    await addProjectComponents(editor, listed)
  } finally {
    placing.value = new Set()
  }
}

function pick(event: MouseEvent, component: Listed) {
  if (event.metaKey || event.ctrlKey) toggle(component.key)
  else if (event.shiftKey) selectTo(component.key)
  else {
    anchor.value = component.key
    void place([component])
  }
}

async function placeSelected() {
  await place(selected.value)
  selectedKeys.value.clear()
}

/** A drag of a selected component brings the whole selection, and of another only itself. */
function onDragStart(event: DragEvent, component: Listed) {
  if (!event.dataTransfer) return
  const dragged = selectedKeys.value.has(component.key) ? selected.value : [component]
  dragProjectComponents(event.dataTransfer, dragged)
}

/** The server as the group is headed: its host, as the address bar shows it. */
const server = computed(() => new URL(codeComponentsDevServer.value).host)
</script>

<template>
  <section v-if="shown.length > 0" data-test-id="assets-project-components" class="mb-3">
    <h2 class="mb-1 truncate px-1 text-2xs font-semibold text-muted">{{ server }}</h2>
    <div class="flex flex-col gap-0.5">
      <template v-for="each in modules" :key="each.module">
        <button
          v-if="isFolder(each)"
          type="button"
          data-test-id="asset-project-module"
          :aria-expanded="isOpen(each)"
          :class="[
            'flex w-full items-center gap-2 rounded px-1.5 py-1 text-start text-xs text-surface hover:bg-hover',
            focusStyles.ring
          ]"
          @click="toggleModule(each.module)"
        >
          <span class="flex size-4 shrink-0 items-center justify-center">
            <icon-lucide-chevron-down v-if="isOpen(each)" class="size-3 text-muted" />
            <icon-lucide-chevron-right v-else data-direction="reading" class="size-3 text-muted" />
          </span>
          <span class="min-w-0 truncate">{{ each.label }}</span>
          <span class="min-w-8 flex-1 truncate text-end text-2xs text-muted">
            {{ each.components.length }}
          </span>
        </button>
        <div
          v-if="!isFolder(each) || isOpen(each)"
          :class="['flex flex-col gap-0.5', isFolder(each) && 'ps-4']"
        >
          <ProjectComponentRow
            v-for="component in each.components"
            :key="component.key"
            :name="component.name"
            :detail="isFolder(each) ? '' : each.module"
            :selected="selectedKeys.has(component.key)"
            :selecting="selected.length > 0"
            :busy="placing.has(component.key)"
            @pick="pick($event, component)"
            @toggle="toggle(component.key)"
            @dragstart="onDragStart($event, component)"
          />
        </div>
      </template>
    </div>
    <div
      v-if="selected.length > 0"
      class="sticky bottom-0 mt-1 flex items-center gap-1 border-t border-border bg-panel py-2"
    >
      <AppButton
        color="primary"
        variant="solid"
        size="sm"
        class="min-w-0 flex-1"
        data-test-id="assets-place-selected"
        :disabled="placing.size > 0"
        @click="placeSelected"
      >
        {{ messages.placeSelected(selected.length) }}
      </AppButton>
      <AppButton
        color="neutral"
        variant="ghost"
        size="sm"
        shape="square"
        :aria-label="messages.clearSelection"
        @click="selectedKeys.clear()"
      >
        <icon-lucide-x class="size-3.5" />
      </AppButton>
    </div>
  </section>
</template>
