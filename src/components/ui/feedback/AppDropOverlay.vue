<script setup lang="ts">
import { useDropOverlayUI, type DropOverlayProps } from './drop-overlay'

const { visible, label, shape, accepts = true, ui } = defineProps<DropOverlayProps>()

const { styles } = useDropOverlayUI({
  variants: () => ({ shape, accepts }),
  ui: () => ({ root: ui?.root, label: ui?.label })
})
</script>

<template>
  <Transition
    enter-active-class="transition-opacity duration-150"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-150"
    leave-to-class="opacity-0"
  >
    <div v-if="visible" data-slot="drop-overlay" :class="styles.root">
      <span v-if="label" role="status" :class="styles.label">
        <icon-lucide-image-plus v-if="accepts" class="size-3.5" />
        {{ label }}
      </span>
    </div>
  </Transition>
</template>
