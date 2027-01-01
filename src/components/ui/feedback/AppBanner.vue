<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'

import { useBannerUI, type BannerProps } from './banner'

const { storageKey, ui } = defineProps<BannerProps>()
const emit = defineEmits<{ action: [] }>()
const slots = defineSlots<{ default(): unknown; action?(): unknown; dismiss?(): unknown }>()

const dismissed = storageKey ? useLocalStorage(storageKey, false) : null
const { styles } = useBannerUI({
  ui: () => ({ root: ui?.root, content: ui?.content, action: ui?.action, dismiss: ui?.dismiss })
})
</script>

<template>
  <div v-if="!dismissed" :class="styles.root" data-slot="banner" role="status">
    <span :class="styles.content"><slot /></span>
    <button
      v-if="slots.action"
      type="button"
      data-slot="banner-action"
      :class="styles.action"
      @click="emit('action')"
    >
      <slot name="action" />
    </button>
    <button
      v-if="storageKey"
      data-slot="banner-dismiss"
      :class="styles.dismiss"
      @click="dismissed = true"
    >
      <slot name="dismiss" />
    </button>
  </div>
</template>
