<script setup lang="ts">
import { computed } from 'vue'

import { WEB_FONT_PROVIDER_IDS } from '@open-pencil/core/text'
import { useMessages } from '@open-pencil/vue/i18n'
import { FontPickerRoot, type FontPickerUI } from '@open-pencil/vue/primitives/FontPicker'

import {
  listFamilies,
  loadFont,
  localFontAccessState,
  requestLocalFontAccess
} from '@/app/editor/fonts'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { useSelectPartsUI } from '@/components/ui/select/select'

const panels = useMessages('panels')
const pickerMessages = useMessages('panels/pickers')
const files = useMessages('files')
/** Where a family comes from; an online provider keeps its own name. */
const sourceNames = computed<Partial<Record<string, string>>>(() => ({
  local: pickerMessages.value.fontSourceLocal,
  bundled: pickerMessages.value.fontSourceBundled,
  fallback: pickerMessages.value.fontSourceFallback
}))
/** The placeholder shows while no family is set, such as Mixed for texts in different fonts. */
const { label: labelProp, placeholder } = defineProps<{ label?: string; placeholder?: string }>()
const label = computed(() => labelProp ?? panels.value.fontFamily)
const modelValue = defineModel<string>({ required: true })
const emit = defineEmits<{ select: [family: string] }>()

const cls = usePopoverUI({
  content: 'w-[var(--reka-combobox-trigger-width)] min-w-56 overflow-hidden p-0'
})
const selectCls = useSelectPartsUI({
  trigger: 'w-full rounded px-2 py-1 text-xs',
  item: 'w-full gap-2 px-3 py-2.5 text-sm leading-tight'
})

const ui = computed<FontPickerUI>(() => ({
  trigger: selectCls.trigger,
  content: cls.content,
  item: selectCls.item,
  search:
    'w-full border-b border-border bg-transparent px-3 py-2 text-sm text-surface outline-none placeholder:text-muted',
  empty: 'px-2 py-3 text-center text-xs text-muted',
  emptyAction:
    'mt-2 rounded bg-accent px-2 py-1 text-xs font-medium text-on-accent disabled:opacity-50'
}))

const previewFontLoads = new Set<string>()

const localFontAccess = {
  state: localFontAccessState,
  load: requestLocalFontAccess
}

function loadPreviewFont(family: string, source: string) {
  if (!WEB_FONT_PROVIDER_IDS.includes(source as (typeof WEB_FONT_PROVIDER_IDS)[number])) return
  if (previewFontLoads.has(family)) return
  previewFontLoads.add(family)
  void loadFont(family)
}
</script>

<template>
  <FontPickerRoot
    v-model="modelValue"
    data-test-id="font-picker-root"
    :list-families="listFamilies"
    :local-font-access="localFontAccess"
    :ui="ui"
    :search-placeholder="pickerMessages.searchFonts"
    :empty-search-text="pickerMessages.noFontsFound"
    :empty-fonts-text="pickerMessages.noLocalFontsAvailable"
    :access-prompt-text="pickerMessages.fontAccessPrompt"
    :access-denied-text="pickerMessages.fontAccessDenied"
    :access-unsupported-text="pickerMessages.fontAccessUnsupported"
    :allow-access-label="pickerMessages.allowLocalFonts"
    :loading-label="files.preparing"
    :empty-fonts-hint="pickerMessages.localFontsAccessHint"
    @select="emit('select', $event)"
  >
    <template #trigger>
      <button
        type="button"
        data-test-id="font-picker-trigger"
        :aria-label="label"
        :class="selectCls.trigger"
      >
        <span class="truncate" :class="{ 'text-muted': !modelValue }">{{
          modelValue || placeholder
        }}</span>
        <icon-lucide-chevron-down :class="selectCls.chevron" />
      </button>
    </template>

    <template #item="{ family, selected, source }">
      <div
        data-test-id="font-picker-item"
        class="flex min-w-0 flex-1 items-center gap-2"
        @vue:mounted="loadPreviewFont(family, source)"
      >
        <icon-lucide-check v-if="selected" class="size-3 shrink-0 text-primary" />
        <span v-else class="size-3 shrink-0" />
        <span dir="auto" class="truncate" :style="{ fontFamily: `'${family}', sans-serif` }">{{
          family
        }}</span>
        <span
          class="font-sans ms-auto shrink-0 rounded bg-input px-1.5 py-0.5 text-4xs uppercase text-muted"
        >
          {{ sourceNames[source] ?? source }}
        </span>
      </div>
    </template>
  </FontPickerRoot>
</template>
