<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import type { PhotoResultRow } from '@/app/ai/chat/tool-calls/display'
import PhotoCredit from '@/components/photo-picker/PhotoCredit.vue'

import { chatToolPhotosTheme } from './ui'

/**
 * The photos a stock photo call found or placed, each shown and credited to its photographer and
 * service, and why any search or layer got none.
 */
const { rows } = defineProps<{ rows: PhotoResultRow[] }>()
const ai = useMessages('ai')
const ui = chatToolPhotosTheme()
</script>

<template>
  <ol :class="ui.root()" :aria-label="ai.stockPhotoResults">
    <li v-for="row in rows" :key="row.key" :class="ui.result()">
      <template v-if="row.photo">
        <img
          :src="row.photo.thumbnailURL"
          :alt="row.photo.description ?? ''"
          loading="lazy"
          :class="ui.thumbnail()"
        />
        <div :class="ui.details()">
          <p v-if="row.layer" :class="ui.layer()">{{ row.layer }}</p>
          <p v-if="row.photo.description" :class="ui.description()">
            {{ row.photo.description }}
          </p>
          <p :class="ui.credit()">
            <PhotoCredit :photo="row.photo" :service="row.photo.service" />
          </p>
        </div>
      </template>
      <template v-else>
        <span :class="ui.missing()" aria-hidden="true">
          <icon-lucide-image-off :class="ui.missingIcon()" />
        </span>
        <div :class="ui.details()">
          <p v-if="row.layer" :class="ui.layer()">{{ row.layer }}</p>
          <p :class="ui.failure()">{{ row.error }}</p>
        </div>
      </template>
    </li>
  </ol>
</template>
