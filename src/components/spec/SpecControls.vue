<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, type Component } from 'vue'
import IconCodeXML from '~icons/lucide/code-xml'
import IconHeading1 from '~icons/lucide/heading-1'
import IconHeading2 from '~icons/lucide/heading-2'
import IconHeading3 from '~icons/lucide/heading-3'
import IconList from '~icons/lucide/list'
import IconListOrdered from '~icons/lucide/list-ordered'
import IconListTodo from '~icons/lucide/list-todo'
import IconPilcrow from '~icons/lucide/pilcrow'
import IconTextQuote from '~icons/lucide/text-quote'

import type { SpecMark } from '@open-pencil/core'
import { SPEC_BLOCK_TYPES, type SpecBlockType } from '@open-pencil/core/specs'
import { useMessages } from '@open-pencil/vue/i18n'

import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelToolbar from '@/components/ui/panel/PanelToolbar.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import specControlsTheme from '@/theme/spec-controls'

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

/** The glyph each block type shows beside its name. */
const ICONS: Record<SpecBlockType, Component> = {
  paragraph: IconPilcrow,
  heading1: IconHeading1,
  heading2: IconHeading2,
  heading3: IconHeading3,
  bulleted: IconList,
  numbered: IconListOrdered,
  todo: IconListTodo,
  quote: IconTextQuote,
  code: IconCodeXML
}

const labels = computed<Record<SpecBlockType, string>>(() => ({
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
  return type ? ICONS[type] : undefined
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
          <component :is="ICONS[blockType]" class="me-1.5 size-3.5 shrink-0 text-muted" />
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
