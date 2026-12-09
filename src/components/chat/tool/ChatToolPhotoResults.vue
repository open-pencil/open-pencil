<script setup lang="ts">
import type { PhotoResult } from '@open-pencil/core/tools'
import { useMessages } from '@open-pencil/vue/i18n'

import PhotoCredit from '@/components/photo-picker/PhotoCredit.vue'

import { chatToolPhotosTheme } from './ui'

/**
 * The photos a stock photo search placed, each shown and credited to its photographer and service,
 * and why the layers left without one got none.
 */
const { results } = defineProps<{ results: PhotoResult[] }>()
const ai = useMessages('ai')
const ui = chatToolPhotosTheme()
</script>

<template>
  <ol :class="ui.root()" :aria-label="ai.stockPhotoResults">
    <li v-for="result in results" :key="result.id" :class="ui.result()">
      <template v-if="result.photo">
        <img :src="result.photo.thumbnailURL" alt="" loading="lazy" :class="ui.thumbnail()" />
        <p :class="ui.credit()">
          <PhotoCredit :photo="result.photo" :service="result.photo.provider" />
        </p>
      </template>
      <template v-else>
        <span :class="ui.missing()" aria-hidden="true">
          <icon-lucide-image-off :class="ui.missingIcon()" />
        </span>
        <p :class="ui.failure()">{{ result.error }}</p>
      </template>
    </li>
  </ol>
</template>
