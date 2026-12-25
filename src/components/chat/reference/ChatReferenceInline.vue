<script setup lang="ts">
import type { ChatReference } from '@/app/ai/chat/references/link'
import theme from '@/theme/chat/reference'

import ChatReferenceChip from './ChatReferenceChip.vue'

/** A reference in a line of text, on one line with the punctuation that touches it. */
const {
  reference,
  before = '',
  after = ''
} = defineProps<{ reference: ChatReference; before?: string; after?: string }>()
</script>

<template>
  <span :class="before || after ? theme.slots.held : undefined"
    >{{ before }}<ChatReferenceChip :reference="reference" />{{ after }}</span
  >
</template>
