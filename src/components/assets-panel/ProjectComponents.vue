<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'

import type { ProjectComponent } from '@open-pencil/code-components/schema'
import { codeComponentName } from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'
import { focusStyles } from '@open-pencil/theme'
import { useLocale } from '@open-pencil/vue/i18n'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { placeProjectComponent } from '@/app/code/components/instances'
import { useProjectComponents } from '@/app/code/components/project'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

/**
 * The components of the project whose dev server the settings name, under the server's address:
 * one click places a component at the centre of the view.
 */
const { query } = defineProps<{ query: string }>()
const emit = defineEmits<{ count: [count: number] }>()

const editor = useEditorStore()
const { locale } = useLocale()
const components = useProjectComponents()
const placing = ref<string | null>(null)

const shown = computed(() => {
  const normalized = query.trim().toLowerCase()
  return components.value
    .map((component) => ({
      ...component,
      name: codeComponentName(component),
      key: `${component.module}\0${component.export ?? ''}`
    }))
    .filter((component) => component.name.toLowerCase().includes(normalized))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, locale.value) || a.module.localeCompare(b.module, locale.value)
    )
})
watchEffect(() => emit('count', shown.value.length))

/** The server as the group is headed: its host, as the address bar shows it. */
const server = computed(() => new URL(codeComponentsDevServer.value).host)

async function place(component: ProjectComponent, key: string) {
  if (placing.value) return
  placing.value = key
  try {
    const center = editor.viewportCanvasCenter()
    await placeProjectComponent(editor, component, editor.screenToCanvas(center.x, center.y))
  } catch (error) {
    toast.error(errorMessage(error))
  } finally {
    placing.value = null
  }
}
</script>

<template>
  <section v-if="shown.length > 0" data-test-id="assets-project-components" class="mb-3">
    <h2 class="mb-1 truncate px-1 text-2xs font-semibold text-muted">{{ server }}</h2>
    <div class="flex flex-col gap-0.5">
      <button
        v-for="component in shown"
        :key="component.key"
        type="button"
        data-test-id="asset-project-component"
        :aria-busy="placing === component.key"
        :class="[
          'flex w-full items-center gap-2 rounded px-1.5 py-1 text-start text-xs text-surface hover:bg-hover',
          focusStyles.ring
        ]"
        @click="place(component, component.key)"
      >
        <icon-lucide-braces class="size-3.5 shrink-0 text-component" aria-hidden="true" />
        <span class="min-w-0 truncate">{{ component.name }}</span>
        <span class="min-w-8 flex-1 truncate text-end text-2xs text-muted">
          {{ component.module }}
        </span>
      </button>
    </div>
  </section>
</template>
