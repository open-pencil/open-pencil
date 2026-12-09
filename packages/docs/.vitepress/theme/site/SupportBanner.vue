<script setup lang="ts">
import { SUPPORT_BANNER_DISMISSED_CLASS, SUPPORT_BANNER_STORAGE_KEY } from '#docs/support-banner.ts'
import { useStorage } from '@vueuse/core'
import { useData } from 'vitepress'
import { computed } from 'vue'

import { DONATE_URL } from './links'
import { SITE_MESSAGES } from './messages'

/**
 * A line above the header asking for donations, on every page until the reader closes it. Whether
 * it shows is decided by a class on `<html>` that `supportBannerHead` sets before the first paint.
 */
const { localeIndex } = useData()
const messages = computed(
  () => SITE_MESSAGES[localeIndex.value as keyof typeof SITE_MESSAGES] ?? SITE_MESSAGES.root
)
// Not `useLocalStorage`: it reads `window.localStorage` unguarded, which throws where the browser
// blocks site storage. Without storage, closing still works for the page that is open.
const dismissed = useStorage(SUPPORT_BANNER_STORAGE_KEY, false, undefined, {
  initOnMounted: true
})

function dismiss() {
  dismissed.value = true
  document.documentElement.classList.add(SUPPORT_BANNER_DISMISSED_CLASS)
}
</script>

<template>
  <div class="support-banner">
    <p>
      <span class="lead">{{ messages.supportBanner }}</span>
      <a :href="DONATE_URL" target="_blank" rel="noopener">{{ messages.supportLink }} →</a>
    </p>
    <button type="button" class="close" :aria-label="messages.dismiss" @click="dismiss">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" />
      </svg>
    </button>
  </div>
</template>

<style>
/* VitePress moves its header, sidebar, and content down by this height. */
:root {
  --vp-layout-top-height: 40px;
}

html.support-banner-dismissed {
  --vp-layout-top-height: 0px;
}

html.support-banner-dismissed .support-banner {
  display: none;
}
</style>

<style scoped>
.support-banner {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  z-index: var(--vp-z-index-layout-top);
  display: flex;
  align-items: center;
  justify-content: center;
  height: var(--vp-layout-top-height);
  padding: 0 48px;
  /* The brand tint is translucent: over the page colour, content scrolls under it, not through. */
  background: linear-gradient(var(--vp-c-brand-soft), var(--vp-c-brand-soft)), var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 13px;
  line-height: 1.3;
}

p {
  margin: 0;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lead {
  margin-right: 6px;
}

a {
  color: var(--vp-c-brand-1);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}

a:hover {
  color: var(--vp-c-brand-2);
}

.close {
  position: absolute;
  top: 50%;
  right: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: var(--vp-c-text-2);
  transform: translateY(-50%);
}

.close:hover {
  background-color: var(--vp-c-default-soft);
  color: var(--vp-c-text-1);
}

.close svg {
  width: 14px;
  height: 14px;
}

/* Phones keep the link alone, which carries the ask by itself. */
@media (max-width: 640px) {
  .lead {
    display: none;
  }
}
</style>
