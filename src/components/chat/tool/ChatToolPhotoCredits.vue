<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import type { PlacedPhoto } from '@/app/ai/chat/tool-calls/display'
import PhotoCredit from '@/components/photo-picker/PhotoCredit.vue'

import { chatToolCreditsTheme } from './ui'

/** A credit for each photo a stock photo search placed, linking its photographer and service. */
const { photos } = defineProps<{ photos: PlacedPhoto[] }>()
const ai = useMessages('ai')
const ui = chatToolCreditsTheme()
</script>

<template>
  <ul :class="ui.root()" :aria-label="ai.stockPhotoCredits">
    <li v-for="photo in photos" :key="photo.sourceId" :class="ui.credit()">
      <PhotoCredit :photo="photo" :service="photo.provider" />
    </li>
  </ul>
</template>
