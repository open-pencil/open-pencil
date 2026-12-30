<script setup lang="ts">
import { useExternalLinks } from '@/app/shell/external-links'
import { useShellMenu } from '@/app/shell/menu/use'
import { useFullscreenKey } from '@/app/shell/title-bar/fullscreen'
import TitleBarDragStrip from '@/components/shell/TitleBarDragStrip.vue'

useShellMenu()
useExternalLinks()
useFullscreenKey()
</script>

<template>
  <slot />
  <TitleBarDragStrip />
</template>
