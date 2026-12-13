<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import { openExternalLink } from '@/app/shell/ui'
import { nodeIcon } from '@/components/icons'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import inspectorTheme from '@/theme/variables/inspector'

import LibraryBrowserProperties from './LibraryBrowserProperties.vue'
import type { LibraryPlayground } from './useLibraryBrowser'

/**
 * The selected component: its name, description, property controls, and documentation, beside
 * the stage, or with `layout="full"` under it where the browser is narrow.
 */
const {
  playground,
  root,
  layout = 'side'
} = defineProps<{
  playground: LibraryPlayground
  root: SceneNode
  layout?: 'side' | 'full'
}>()
const emit = defineEmits<{ reset: [] }>()
const messages = useMessages('panels/libraries/browser')
const panels = useMessages('panels')
const ui = computed(() => tv(inspectorTheme)({ layout }))

const hasProperties = computed(() => {
  // A variant switch can bring other properties; the private editor's version marks it.
  void playground.editor.state.sceneVersion
  return (
    playground.editor.getInstanceComponentPropertyDefinitions(playground.preview.instanceId)
      .length > 0
  )
})
</script>

<template>
  <aside :class="ui.root()" data-test-id="library-browser-inspector">
    <section :class="ui.section()">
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

    <section v-if="hasProperties" :class="ui.section()">
      <div class="flex items-center justify-between">
        <h3 :class="ui.title()">{{ panels.properties }}</h3>
        <IconButton
          :label="messages.resetProperties"
          data-test-id="library-browser-reset"
          @click="emit('reset')"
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

    <section v-if="root.symbolLinks.length > 0" :class="ui.section()">
      <h3 :class="ui.title()">{{ panels.documentation }}</h3>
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
</template>
