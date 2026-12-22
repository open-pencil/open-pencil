<script setup lang="ts">
import { computed, inject, ref } from 'vue'

import { chatReference } from '@/app/ai/chat/references/link'
import { STREAMING_WORD_CLASS } from '@/app/shell/markdown/animate'
import { MARKDOWN_ANIMATING } from '@/components/markdown/context'

import ChatReferenceInline from './ChatReferenceInline.vue'

/** The `chat-reference` element `referencePlugin` makes of a reference link in a reply. */
const {
  kind,
  target,
  label,
  before = '',
  after = ''
} = defineProps<{ kind: string; target: string; label: string; before?: string; after?: string }>()

// A kind the chat does not know stays plain text.
const reference = computed(() => chatReference(kind, target, label))
// It arrives as one word of a streaming reply, so it fades in like one.
const animating = inject(MARKDOWN_ANIMATING, ref(false))
</script>

<template>
  <ChatReferenceInline
    v-if="reference"
    :reference="reference"
    :before="before"
    :after="after"
    :class="animating ? STREAMING_WORD_CLASS : undefined"
  />
  <span v-else>{{ before }}{{ label }}{{ after }}</span>
</template>
