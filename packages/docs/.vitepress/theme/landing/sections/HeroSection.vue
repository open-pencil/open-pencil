<script setup lang="ts">
import IconArrowRight from '~icons/lucide/arrow-right'
import IconDownload from '~icons/lucide/download'
import IconGithub from '~icons/lucide/github'
import IconPenTool from '~icons/lucide/pen-tool'
import IconClaude from '~icons/simple-icons/claude'
import IconCursor from '~icons/simple-icons/cursor'
import IconOpenAI from '~icons/simple-icons/openai'
import IconProductHunt from '~icons/simple-icons/producthunt'

import { LINKS } from '../content/links'
import { useLandingMessages, useLocalePath } from '../content/messages'
import CopyCommand from '../download/CopyCommand.vue'
import ActionButton from '../ui/ActionButton.vue'

const messages = useLandingMessages()
const localePath = useLocalePath()
</script>

<template>
  <section class="hero">
    <div class="main">
      <a class="launch" :href="LINKS.productHunt">
        <IconProductHunt class="launch-logo" aria-hidden="true" />
        {{ messages.hero.productHunt }}
        <IconArrowRight class="launch-arrow" aria-hidden="true" />
      </a>
      <h1>{{ messages.hero.title }}</h1>
      <p class="lede">{{ messages.hero.lede }}</p>
      <div class="landing-actions">
        <ActionButton :href="LINKS.app" :icon="IconPenTool" primary>
          {{ messages.hero.open }}
        </ActionButton>
        <ActionButton :href="localePath(LINKS.downloadPage)" :icon="IconDownload">
          {{ messages.hero.download }}
        </ActionButton>
        <ActionButton :href="LINKS.github" :icon="IconGithub">{{
          messages.hero.github
        }}</ActionButton>
      </div>
    </div>

    <!-- For a visitor who already has an assistant: what it does here, and the address to add. -->
    <aside class="card">
      <div class="icons" aria-hidden="true"><IconClaude /><IconOpenAI /><IconCursor /></div>
      <p class="title">{{ messages.connect.title }}</p>
      <p class="detail">{{ messages.connect.detail }}</p>
      <CopyCommand :command="LINKS.mcp" />
      <a class="guide" :href="localePath(LINKS.mcpPairing, { translated: false })">
        {{ messages.connect.guide }}
        <IconArrowRight aria-hidden="true" />
      </a>
    </aside>
  </section>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 348px;
  gap: 40px;
  align-items: center;
  padding-top: 72px;
}

/* A pill like the card's border and fill, so the launch reads as part of the page. */
.launch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 28px;
  padding: 6px 12px 6px 7px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  transition: border-color 0.2s ease;
}

.launch:hover {
  border-color: var(--vp-c-text-3);
}

.launch-logo {
  flex: none;
  width: 18px;
  height: 18px;
  /* Product Hunt's own orange. */
  color: #da552f;
}

.launch-arrow {
  width: 14px;
  height: 14px;
  color: var(--vp-c-text-3);
  transition: transform 0.2s ease;
}

.launch:hover .launch-arrow {
  transform: translateX(3px);
}

h1 {
  font-size: clamp(36px, 6vw, 64px);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

.lede {
  max-width: 640px;
  margin-top: 20px;
  color: var(--vp-c-text-2);
  font-size: clamp(16px, 2vw, 19px);
  line-height: 1.55;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 20px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 18px;
  background: var(--vp-c-bg-soft);
  font-size: 14px;
  line-height: 1.6;
}

.icons {
  display: flex;
  gap: 10px;
  margin-bottom: 6px;
  color: var(--vp-c-text-1);
}

.icons svg {
  width: 20px;
  height: 20px;
}

.title {
  color: var(--vp-c-text-1);
  font-size: 17px;
  font-weight: 600;
  line-height: 1.35;
}

.detail {
  color: var(--vp-c-text-2);
}

.card :deep(.command) {
  display: flex;
  margin-top: 6px;
  background: var(--vp-c-bg);
}

/* Like the FAQ's and the roadmap's links to the page that says more. */
.guide {
  display: inline-flex;
  align-items: center;
  align-self: flex-end;
  gap: 6px;
  margin-top: 4px;
  color: var(--vp-c-brand-1);
  font-weight: 500;
  text-decoration: none;
}

.guide svg {
  width: 14px;
  height: 14px;
  transition: transform 0.2s ease;
}

.guide:hover svg {
  transform: translateX(3px);
}

@media (max-width: 1000px) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }
}

@media (max-width: 860px) {
  .hero {
    padding-top: 40px;
  }
}

/* The narrowest phones: keep the pill on one line in every locale. */
@media (max-width: 400px) {
  .launch {
    font-size: 12px;
  }

  .launch-arrow {
    display: none;
  }
}
</style>
