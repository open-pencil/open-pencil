<script setup lang="ts">
import { tabBarIsTitleBar, titleBarRowStyle, windowButtonsShown } from '@/app/shell/title-bar'
</script>

<!--
  A modal dialog's overlay covers the tab bar, which on the desktop can be the window's title bar,
  so the window would not move while a dialog is open. This strip keeps the title-bar row draggable above
  the overlay and below the dialog. It shows only while a dialog overlay is on the page, and the
  dialog does not count a press on it as one outside (`AppDialogRoot.vue`).
-->
<template>
  <div
    v-if="tabBarIsTitleBar && windowButtonsShown"
    data-tauri-drag-region
    data-slot="title-bar-drag-strip"
    aria-hidden="true"
    class="pointer-events-auto fixed inset-x-0 top-0 z-45 hidden [body:has([data-slot$=dialog-overlay])_&]:block"
    :style="titleBarRowStyle"
  />
</template>
