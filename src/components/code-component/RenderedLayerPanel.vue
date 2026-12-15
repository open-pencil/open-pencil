<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { readCodeComponent, readCodeSource } from '@open-pencil/scene-graph/code-components'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'
import { useMessages } from '@open-pencil/vue/i18n'

import { generatedCodeAsync } from '@/app/code/generated'
import { useEditorStore } from '@/app/editor/active-store'
import LazyCodeViewer from '@/components/code-editor/LazyCodeViewer.vue'
import { sceneNodeIcon } from '@/components/icons'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/**
 * A layer a code component rendered, as the Design panel shows it: what rendered it and where
 * its source is, and its styles to read. Nothing here changes it, since the next render of its
 * component would replace the change.
 */
const { node } = defineProps<{ node: SceneNode }>()

const store = useEditorStore()
const panels = useMessages('panels')

/** The component that rendered the layer, with the line of its file the layer's element is on. */
const origin = computed(() => {
  void store.state.sceneVersion
  const frame = inspectedFrame(store.graph, node)
  const component = frame && readCodeComponent(frame)
  if (!component) return null
  const line = readCodeSource(node)?.line
  return line === undefined ? component.filename : `${component.filename}:${line}`
})

/** A stylesheet's style rules with one declaration to a line, as the browser reads them. */
function declarationLines(css: string): string {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  return Array.from(sheet.cssRules)
    .filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
    .map((rule) => {
      const declarations = Array.from(
        rule.style,
        (property) => `  ${property}: ${rule.style.getPropertyValue(property)};`
      )
      return [`${rule.selectorText} {`, ...declarations, '}'].join('\n')
    })
    .join('\n\n')
}

/** The layer's stylesheet as the HTML export writes it; the latest asked for is the one shown. */
const styles = shallowRef('')
let asked = 0
watch(
  [() => node.id, () => store.state.sceneVersion],
  async ([id]) => {
    const current = ++asked
    const { code } = await generatedCodeAsync('html-css', 'css', store.graph, [id])
    if (current !== asked) return
    const page = new DOMParser().parseFromString(code, 'text/html')
    styles.value = declarationLines(page.querySelector('style')?.textContent ?? '')
  },
  { immediate: true }
)
</script>

<template>
  <div data-test-id="design-panel-rendered" class="flex-1 overflow-x-hidden overflow-y-auto pb-4">
    <PanelHeader>
      <template #icon>
        <component :is="sceneNodeIcon(node)" class="size-3.5" aria-hidden="true" />
      </template>
      <span role="heading" aria-level="2" class="min-w-0 truncate">{{ node.name }}</span>
    </PanelHeader>
    <PanelSection
      v-if="origin"
      :label="panels.codeRenderedBy({ component: origin })"
      :ui="{ title: 'text-component' }"
      data-test-id="rendered-layer-origin"
    >
      <p class="text-2xs leading-snug text-muted">{{ panels.codeRenderedHint }}</p>
    </PanelSection>
    <PanelSection
      v-if="styles"
      :label="panels.codeRenderedStyles"
      data-test-id="rendered-layer-styles"
    >
      <LazyCodeViewer :code="styles" language="css" :label="panels.codeRenderedStyles" />
    </PanelSection>
  </div>
</template>
