<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { StockPhotoResult } from '@open-pencil/core/tools'
import { linkTheme } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import { PHOTO_SERVICES } from '@/app/editor/photos/search'
import LinkedText from '@/components/links/LinkedText.vue'

/**
 * "Photo by {photographer} on {service}", linking the photographer's page and the service's site,
 * as Unsplash's API terms ask of every photo shown; a service it does not know stays unlinked.
 */
const { photo, service } = defineProps<{
  /** Nothing shows without one. */
  photo: Pick<StockPhotoResult, 'photographer' | 'photographerURL'> | undefined
  /** The service's id, such as `unsplash`. */
  service: string
}>()

const pickerMessages = useMessages('panels/pickers')
const linkClass = tv(linkTheme)().base()

const info = computed(() => PHOTO_SERVICES.find((item) => item.id === service))
// The placeholders stay in the sentence, so each link falls where the language puts it.
const text = computed(() =>
  pickerMessages.value.photoCredit({ photographer: '{photographer}', service: '{service}' })
)
const links = computed(() => ({
  photographer: photo && { href: photo.photographerURL, label: photo.photographer },
  service: { href: info.value?.siteURL, label: info.value?.name ?? service }
}))
</script>

<template>
  <LinkedText v-if="photo" :text="text" :links="links" :link-class="linkClass" />
</template>
