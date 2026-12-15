<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core'
import { ref, useTemplateRef } from 'vue'

import { type ShaderDefinition } from '@open-pencil/core/shaders'
import { shaderEffectPreview } from '@open-pencil/vue/controls/shader'

/** A small still of an effect, drawn the first time its row scrolls into view. */
const { effect } = defineProps<{ effect?: ShaderDefinition }>()

const root = useTemplateRef<HTMLElement>('root')
const src = ref<string | null>(null)

const { stop } = useIntersectionObserver(root, ([entry]) => {
  if (!entry?.isIntersecting || !effect) return
  stop()
  void shaderEffectPreview(effect).then((url) => {
    src.value = url
    return url
  })
})
</script>

<template>
  <span
    ref="root"
    class="block h-8 w-12 shrink-0 overflow-hidden rounded border border-border bg-input"
  >
    <img v-if="src" :src="src" alt="" class="size-full object-cover" />
  </span>
</template>
