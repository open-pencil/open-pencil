<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import type { PlacedPhoto } from '@/app/ai/chat/tool-calls/display'
import PhotoCredit from '@/components/photo-picker/PhotoCredit.vue'

import { chatToolSourcesTheme } from './ui'

/** The photos a stock photo search placed, each credited to its photographer and service. */
const { photos } = defineProps<{ photos: PlacedPhoto[] }>()
const ai = useMessages('ai')
const ui = chatToolSourcesTheme()
</script>

<template>
  <ol :class="ui.root()" :aria-label="ai.stockPhotoCredits">
    <li v-for="photo in photos" :key="photo.sourceId" :class="[ui.source(), ui.meta()]">
      <PhotoCredit :photo="photo" :service="photo.provider" />
    </li>
  </ol>
</template>
