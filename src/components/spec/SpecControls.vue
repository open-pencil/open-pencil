<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, type Component } from 'vue'

import type { SpecMark } from '@open-pencil/core'
import { SPEC_BLOCK_TYPES, type SpecBlockType } from '@open-pencil/core/specs'
import { specBlockTypeLabels } from '@open-pencil/vue/canvas/text-edit'
import { useMessages } from '@open-pencil/vue/i18n'

import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelToolbar from '@/components/ui/panel/PanelToolbar.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import specControlsTheme from '@/theme/spec-controls'

import { SPEC_BLOCK_ICONS } from './block-icons'

/**
 * The block of a spec being typed into, formatted with what Markdown can hold: its type, and its
 * selected words' marks. Font, size, and color are the spec's own, so they are not offered.
 */
const { blockType, marks } = defineProps<{
  /** The block's type, or null while it is read or when no type stands for it. */
  blockType: SpecBlockType | null
  /** The marks the selected words have. */
  marks: readonly SpecMark[]
}>()

const emit = defineEmits<{
  'update:blockType': [type: SpecBlockType]
  toggle: [mark: SpecMark]
}>()

const panels = useMessages('panels')
const menu = useMessages('menu')
const styles = tv(specControlsTheme)

const labels = computed(() => specBlockTypeLabels(panels.value))

const options = computed(() =>
  SPEC_BLOCK_TYPES.map((value) => ({ value, label: labels.value[value] }))
)

const selected = computed({
  get: () => blockType ?? '',
  set: (value: string | number) => {
    const type = SPEC_BLOCK_TYPES.find((candidate) => candidate === value)
    if (type && type !== blockType) emit('update:blockType', type)
  }
})

/** The glyph of an option, whose value the select types as its model's. */
function iconOf(value: string | number): Component | undefined {
  const type = SPEC_BLOCK_TYPES.find((candidate) => candidate === value)
  return type ? SPEC_BLOCK_ICONS[type] : undefined
}

function active(mark: SpecMark): boolean {
  return marks.includes(mark)
}
</script>

<template>
  <div :class="styles().root()">
    <PanelFieldGroup :label="panels.specBlock">
      <AppSelect
        v-model="selected"
        :label="panels.specBlock"
        :options="options"
        :placeholder="panels.specBlock"
        data-property="spec-block-type"
      >
        <template v-if="blockType" #leading>
          <component
            :is="SPEC_BLOCK_ICONS[blockType]"
            class="me-1.5 size-3.5 shrink-0 text-muted"
          />
        </template>
        <template #option="{ option }">
          <span class="flex items-center gap-1.5">
            <component :is="iconOf(option.value)" class="size-3.5 shrink-0" />
            {{ option.label }}
          </span>
        </template>
      </AppSelect>
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.textFormatting">
      <PanelToolbar :label="panels.textFormatting">
        <IconButton
          toggle
          :label="`${menu.bold} (${appMenuShortcutLabel('text.bold')})`"
          size="xs"
          :active="active('bold')"
          data-property="spec-bold"
          @click="emit('toggle', 'bold')"
        >
          <icon-lucide-bold class="size-3.5" />
        </IconButton>
        <IconButton
          toggle
          :label="`${menu.italic} (${appMenuShortcutLabel('text.italic')})`"
          size="xs"
          :active="active('italic')"
          data-property="spec-italic"
          @click="emit('toggle', 'italic')"
        >
          <icon-lucide-italic class="size-3.5" />
        </IconButton>
        <IconButton
          toggle
          :label="menu.strikethrough"
          size="xs"
          :active="active('strikethrough')"
          data-property="spec-strikethrough"
          @click="emit('toggle', 'strikethrough')"
        >
          <icon-lucide-strikethrough class="size-3.5" />
        </IconButton>
        <IconButton
          toggle
          :label="panels.code"
          size="xs"
          :active="active('code')"
          data-property="spec-code"
          @click="emit('toggle', 'code')"
        >
          <icon-lucide-code class="size-3.5" />
        </IconButton>
      </PanelToolbar>
    </PanelFieldGroup>
  </div>
</template>
