<script setup lang="ts">
import { useExternalLinks } from '@/app/shell/external-links'
import { useShellMenu } from '@/app/shell/menu/use'
import TitleBarDragStrip from '@/components/shell/TitleBarDragStrip.vue'

useShellMenu()
useExternalLinks()
</script>

<template>
  <slot />
  <TitleBarDragStrip />
</template>
