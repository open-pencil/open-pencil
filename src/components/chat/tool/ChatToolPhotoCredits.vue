<script setup lang="ts">
import type { PhotoResult } from '@open-pencil/core/tools'
import { useMessages } from '@open-pencil/vue/i18n'

import PhotoCredit from '@/components/photo-picker/PhotoCredit.vue'

import { chatToolSourcesTheme } from './ui'

/**
 * What a stock photo search did with each request: the photo placed, credited to its photographer
 * and service, or why none was.
 */
const { results } = defineProps<{ results: PhotoResult[] }>()
const ai = useMessages('ai')
const ui = chatToolSourcesTheme()
</script>

<template>
  <ol :class="ui.root()" :aria-label="ai.stockPhotoCredits">
    <li v-for="result in results" :key="result.id" :class="ui.source()">
      <p v-if="result.photo" :class="ui.meta()">
        <PhotoCredit :photo="result.photo" :service="result.photo.provider" />
      </p>
      <p v-else :class="ui.failure()">{{ result.id }}: {{ result.error }}</p>
    </li>
  </ol>
</template>
