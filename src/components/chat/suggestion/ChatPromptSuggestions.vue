<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { PromptSuggestionGroup, PromptSuggestionGroupId } from '@/app/ai/chat/suggestions/list'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'

import { chatSuggestionsTheme } from '../ui'
import { SUGGESTION_GROUP_ICONS, SUGGESTION_ICONS } from './icons'

/**
 * Example requests by what they are for: a chip per group, which opens that group's requests,
 * and a request is picked by clicking it. A document with one group lists its requests at once.
 */
const { groups } = defineProps<{ groups: readonly PromptSuggestionGroup[] }>()
const emit = defineEmits<{
  /** The request's text, in the interface language. */
  pick: [text: string]
}>()
const messages = useMessages('ai/suggestions')
const ui = chatSuggestionsTheme()

const opened = ref<PromptSuggestionGroupId | null>(null)
/** The group whose requests show: the one opened, or the only one there is. */
const shown = computed(() =>
  groups.length === 1 ? groups[0] : groups.find((group) => group.id === opened.value)
)
// The groups change with the document, and one that is gone cannot stay open.
watch(
  () => groups.map((group) => group.id).join(','),
  () => {
    opened.value = null
  }
)

const root = useTemplateRef<HTMLElement>('root')
/** Focus follows the swap, so the keyboard stays where the person was working. */
async function show(group: PromptSuggestionGroupId | null): Promise<void> {
  const left = opened.value
  opened.value = group
  await nextTick()
  const target = group ? '[data-slot="action-row"]' : `[data-group="${left}"]`
  root.value?.querySelector<HTMLElement>(target)?.focus()
}
</script>

<template>
  <section
    v-if="groups.length"
    ref="root"
    :class="ui.root()"
    :aria-label="messages.heading"
    data-test-id="chat-prompt-suggestions"
  >
    <div v-if="shown" :class="ui.list()">
      <header v-if="groups.length > 1 && shown.id" :class="ui.header()">
        <IconButton :label="messages.allExamples" @click="show(null)">
          <icon-lucide-chevron-left data-direction="reading" class="size-3.5" />
        </IconButton>
        {{ messages[`${shown.id}Group`] }}
      </header>
      <AppActionRow
        v-for="suggestion in shown.suggestions"
        :key="suggestion.id"
        :ui="{ description: ui.rowText() }"
        :data-test-id="`chat-prompt-suggestion-${suggestion.id}`"
        @click="emit('pick', messages[`${suggestion.id}Prompt`])"
      >
        <template #leading>
          <component :is="SUGGESTION_ICONS[suggestion.id]" :class="ui.rowIcon()" />
        </template>
        {{ messages[`${suggestion.id}Title`] }}
        <template #description>{{ messages[`${suggestion.id}Prompt`] }}</template>
      </AppActionRow>
    </div>
    <div v-else :class="ui.groups()">
      <template v-for="{ id } in groups" :key="id ?? ''">
        <AppButton
          v-if="id"
          variant="outline"
          shape="pill"
          size="sm"
          :data-group="id"
          @click="show(id)"
        >
          <template #leading><component :is="SUGGESTION_GROUP_ICONS[id]" /></template>
          {{ messages[`${id}Group`] }}
        </AppButton>
      </template>
    </div>
  </section>
</template>
