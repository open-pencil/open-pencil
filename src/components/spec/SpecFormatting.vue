<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { computed } from 'vue'

import type { SpecMark } from '@open-pencil/core'
import {
  SPEC_BLOCK_TYPES,
  specBlockOf,
  specBlockType,
  type SpecBlockType
} from '@open-pencil/core/specs'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import LinkField from '@/components/properties/typography/LinkField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/**
 * Formatting the spec block being typed into with what Markdown can hold: the block's type and
 * its words' marks and links. Font, size, and color are the spec's own, so they are not offered.
 */
const store = useEditorStore()
const panels = useMessages('panels')
const menu = useMessages('menu')

/** The block being typed into and its marks, read again as the text or its selection changes. */
const formatting = computed(() => {
  void store.state.sceneVersion
  return store.specFormatting()
})

/** The type of the block being typed into, read from its Markdown by Comark. */
const blockType = computedAsync<SpecBlockType | null>(async () => {
  void store.state.sceneVersion
  const textId = formatting.value?.textId
  const node = textId ? store.graph.getNode(textId) : undefined
  const found = node ? specBlockOf(store.graph, node) : null
  const block = found ? readSpecBlock(found.layer) : null
  return block ? specBlockType(block) : null
}, null)

const blockTypeLabels = computed<Record<SpecBlockType, string>>(() => ({
  paragraph: panels.value.specParagraph,
  heading1: panels.value.specHeading({ level: 1 }),
  heading2: panels.value.specHeading({ level: 2 }),
  heading3: panels.value.specHeading({ level: 3 }),
  bulleted: panels.value.listBulleted,
  numbered: panels.value.listNumbered,
  todo: panels.value.specTodoList,
  quote: panels.value.specQuote,
  code: panels.value.specCodeBlock
}))

const blockTypeOptions = computed(() =>
  SPEC_BLOCK_TYPES.map((value) => ({ value, label: blockTypeLabels.value[value] }))
)

function turnInto(value: unknown) {
  const type = SPEC_BLOCK_TYPES.find((candidate) => candidate === value)
  if (type && type !== blockType.value) void store.turnSpecBlockInto(type)
}

const marks = computed<{ mark: SpecMark; label: string; icon: string }[]>(() => [
  {
    mark: 'bold',
    label: `${menu.value.bold} (${appMenuShortcutLabel('text.bold')})`,
    icon: 'bold'
  },
  {
    mark: 'italic',
    label: `${menu.value.italic} (${appMenuShortcutLabel('text.italic')})`,
    icon: 'italic'
  },
  { mark: 'strikethrough', label: menu.value.strikethrough, icon: 'strikethrough' },
  { mark: 'code', label: panels.value.code, icon: 'code' }
])

function active(mark: SpecMark): boolean {
  return formatting.value?.marks.includes(mark) ?? false
}
</script>

<template>
  <template v-if="formatting">
    <PanelFieldGroup :label="panels.specBlock" class="mt-3 mb-3">
      <AppSelect
        :label="panels.specBlock"
        :model-value="blockType ?? ''"
        :options="blockTypeOptions"
        :placeholder="panels.mixed"
        data-test-id="spec-block-type"
        @update:model-value="turnInto"
      />
    </PanelFieldGroup>
    <PanelFieldGroup
      :label="panels.textFormatting"
      class="mb-3"
      :ui="{ container: 'flex-row gap-1.5' }"
    >
      <div
        class="inline-flex items-center gap-0.5 rounded bg-panel-field p-0.5 hover:bg-panel-field-hover"
        role="toolbar"
        :aria-label="panels.textFormatting"
        data-test-id="spec-formatting"
      >
        <IconButton
          v-for="item in marks"
          :key="item.mark"
          :label="item.label"
          size="xs"
          :active="active(item.mark)"
          :data-mark="item.mark"
          @click="store.toggleSpecMark(item.mark)"
        >
          <icon-lucide-bold v-if="item.icon === 'bold'" class="size-3.5" />
          <icon-lucide-italic v-else-if="item.icon === 'italic'" class="size-3.5" />
          <icon-lucide-strikethrough v-else-if="item.icon === 'strikethrough'" class="size-3.5" />
          <icon-lucide-code v-else class="size-3.5" />
        </IconButton>
      </div>
    </PanelFieldGroup>
    <LinkField :node-id="formatting.textId" />
  </template>
</template>
