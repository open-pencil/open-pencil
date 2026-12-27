<script setup lang="ts">
import { computed } from 'vue'

import { findReferences, type ChatReference } from '@/app/ai/chat/references/link'
import { splitAfter, splitBefore } from '@/app/ai/chat/references/punctuation'

import ChatReferenceInline from './ChatReferenceInline.vue'

/** Plain text, such as what the person wrote, with its references shown as chips. */
const { text } = defineProps<{ text: string }>()

type Segment =
  | { key: number; text: string }
  | { key: number; reference: ChatReference; before: string; after: string }

const segments = computed<Segment[]>(() => {
  const result: Segment[] = []
  let at = 0
  const references = findReferences(text)
  for (const [index, { reference, start, end }] of references.entries()) {
    const before = splitBefore(text.slice(at, start))
    if (before.rest) result.push({ key: at, text: before.rest })
    const after = splitAfter(text.slice(end, references[index + 1]?.start))
    result.push({ key: start, reference, before: before.marks, after: after.marks })
    at = end + after.marks.length
  }
  if (at < text.length) result.push({ key: at, text: text.slice(at) })
  return result
})
</script>

<template>
  <template v-for="segment in segments" :key="segment.key">
    <ChatReferenceInline
      v-if="'reference' in segment"
      :reference="segment.reference"
      :before="segment.before"
      :after="segment.after"
    />
    <template v-else>{{ segment.text }}</template>
  </template>
</template>
