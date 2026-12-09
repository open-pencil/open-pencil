<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { StockPhoto } from '@open-pencil/core/tools'
import { linkTheme } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import LinkedText from '@/components/links/LinkedText.vue'

/**
 * "Photo by {photographer} on {service}", linking the photographer's page and the service's site,
 * as Unsplash's API terms ask of every photo shown.
 */
const { photo, service } = defineProps<{
  /** Nothing shows without one. */
  photo: Pick<StockPhoto, 'photographer' | 'photographerURL'> | undefined
  service: StockPhoto['service']
}>()

const pickerMessages = useMessages('panels/pickers')
const linkClass = tv(linkTheme)().base()

// The placeholders stay in the sentence, so each link falls where the language puts it.
const text = computed(() =>
  pickerMessages.value.photoCredit({ photographer: '{photographer}', service: '{service}' })
)
const links = computed(() => ({
  photographer: photo && { href: photo.photographerURL, label: photo.photographer },
  service: { href: service.siteURL, label: service.label }
}))
</script>

<template>
  <LinkedText v-if="photo" :text="text" :links="links" :link-class="linkClass" />
</template>
