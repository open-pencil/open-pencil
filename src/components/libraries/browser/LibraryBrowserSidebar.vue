<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ComponentTreePage } from '@/app/libraries'
import { nodeIcon } from '@/components/icons'
import sidebarTheme from '@/theme/variables/sidebar'

/**
 * The libraries the browser can show, then the chosen one's components by page and group: a
 * column beside the stage, or with `layout="full"` the whole of a narrow browser.
 */
const {
  libraries,
  fileCount,
  libraryId,
  pages,
  layout = 'side'
} = defineProps<{
  libraries: Array<{ id: string; name: string; count: number | null }>
  fileCount: number
  libraryId: string | null
  pages: ComponentTreePage[]
  layout?: 'side' | 'full'
}>()
const selectedId = defineModel<string | null>('selectedId', { required: true })
const emit = defineEmits<{ selectLibrary: [libraryId: string | null]; pick: [nodeId: string] }>()
const messages = useMessages('panels/libraries/browser')
const ui = tv(sidebarTheme)()

function pick(nodeId: string) {
  selectedId.value = nodeId
  emit('pick', nodeId)
}
</script>

<template>
  <nav
    :class="ui.root({ class: layout === 'full' ? 'w-full flex-1 border-e-0' : undefined })"
    :aria-label="messages.title"
    data-test-id="library-browser-sidebar"
  >
    <section :class="ui.section()">
      <h3 :class="[ui.title(), ui.heading()]">{{ messages.libraries }}</h3>
      <button
        type="button"
        :class="ui.item()"
        :data-active="libraryId === null || undefined"
        :aria-current="libraryId === null ? 'true' : undefined"
        data-test-id="library-browser-source"
        @click="emit('selectLibrary', null)"
      >
        <span class="truncate">{{ messages.thisFile }}</span>
        <span :class="ui.count()">{{ fileCount }}</span>
      </button>
      <button
        v-for="library in libraries"
        :key="library.id"
        type="button"
        :class="ui.item()"
        :data-active="library.id === libraryId || undefined"
        :aria-current="library.id === libraryId ? 'true' : undefined"
        data-test-id="library-browser-source"
        @click="emit('selectLibrary', library.id)"
      >
        <span class="truncate">{{ library.name }}</span>
        <span v-if="library.count !== null" :class="ui.count()">{{ library.count }}</span>
      </button>
    </section>

    <section v-for="page in pages" :key="page.id" :class="ui.section()">
      <h3 :class="[ui.title(), ui.heading()]">{{ page.name }}</h3>
      <template v-for="group in page.groups" :key="group.name">
        <h4 v-if="group.name" :class="[ui.title(), ui.heading(), 'mt-1 mb-0 font-normal']">
          {{ group.name }}
        </h4>
        <button
          v-for="item in group.items"
          :key="item.node.id"
          type="button"
          :class="ui.item()"
          :style="{ '--depth': group.name ? 1 : 0 }"
          :data-active="item.node.id === selectedId || undefined"
          :aria-current="item.node.id === selectedId ? 'true' : undefined"
          data-test-id="library-browser-component"
          @click="pick(item.node.id)"
        >
          <component :is="nodeIcon(item.node)" class="size-3 shrink-0 text-component" />
          <span :class="ui.groupLabel()">{{ item.label }}</span>
          <span v-if="item.node.type === 'COMPONENT_SET'" :class="ui.count()">
            {{ item.node.childIds.length }}
          </span>
        </button>
      </template>
    </section>
  </nav>
</template>
