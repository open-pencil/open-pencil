<script setup lang="ts">
import { useTemplateRef, watchEffect } from 'vue'

import { useCanvasContext } from '#vue/canvas/context'

const { canvasRef, cursor } = useCanvasContext()
const surfaceRef = useTemplateRef<HTMLCanvasElement>('surfaceRef')

watchEffect(() => {
  canvasRef.value = surfaceRef.value
})
</script>

<template>
  <canvas ref="surfaceRef" v-bind="$attrs" :style="cursor ? { cursor } : undefined" />
</template>

<script lang="ts">
export default { inheritAttrs: false }
</script>
