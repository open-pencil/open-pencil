<script setup lang="ts">
import {
  AccordionContent,
  AccordionHeader,
  AccordionItem,
  AccordionRoot,
  AccordionTrigger
} from 'reka-ui'
import IconArrowRight from '~icons/lucide/arrow-right'
import IconChevronDown from '~icons/lucide/chevron-down'

import { LINKS } from '../content/links'
import { useLandingMessages, useLocalePath } from '../content/messages'

const messages = useLandingMessages()
const localePath = useLocalePath()

/**
 * Where each answer's link goes, in the order every locale lists the questions: Figma, price,
 * keys, connectors, files, agents, code, platforms, comparisons. Guides without a translation
 * link to the English page.
 */
const LINK_TARGETS: Array<{ href: string; translated?: boolean; external?: boolean }> = [
  { href: LINKS.comingFromFigma },
  { href: LINKS.pricing, external: true },
  { href: LINKS.providers },
  { href: LINKS.mcpPairing, translated: false },
  { href: LINKS.privacy },
  { href: LINKS.codingAgents },
  { href: LINKS.exporting },
  { href: LINKS.downloadPage },
  { href: LINKS.comparison }
]

function target(index: number): string | undefined {
  const link = LINK_TARGETS[index]
  if (!link) return undefined
  return link.external ? link.href : localePath(link.href, { translated: link.translated ?? true })
}
</script>

<template>
  <section id="faq" class="landing-section">
    <h2>{{ messages.faq.title }}</h2>
    <AccordionRoot class="questions" type="multiple">
      <AccordionItem
        v-for="(item, index) in messages.faq.items"
        :key="item.question"
        class="item"
        :value="item.question"
      >
        <AccordionHeader as="h3">
          <AccordionTrigger class="trigger">
            {{ item.question }}
            <IconChevronDown aria-hidden="true" />
          </AccordionTrigger>
        </AccordionHeader>
        <AccordionContent class="content">
          <p>{{ item.answer }}</p>
          <a v-if="item.more && target(index)" class="more" :href="target(index)">
            {{ item.more }}
            <IconArrowRight aria-hidden="true" />
          </a>
        </AccordionContent>
      </AccordionItem>
    </AccordionRoot>
  </section>
</template>

<style scoped>
.questions {
  max-width: 760px;
  margin-top: 28px;
  border-top: 1px solid var(--vp-c-divider);
}

.item {
  border-bottom: 1px solid var(--vp-c-divider);
}

.trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 18px 0;
  color: var(--vp-c-text-1);
  font-size: 17px;
  font-weight: 600;
  line-height: 1.4;
  text-align: start;
}

.trigger svg {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--vp-c-text-2);
  transition: transform 0.25s ease;
}

.trigger[data-state='open'] svg {
  transform: rotate(180deg);
}

/* Reka measures the answer and gives its height, so it opens and closes to the right size. */
.content {
  overflow: hidden;
}

.content[data-state='open'] {
  animation: faq-open 0.25s ease;
}

.content[data-state='closed'] {
  animation: faq-close 0.2s ease;
}

p {
  color: var(--vp-c-text-2);
  font-size: 16px;
  line-height: 1.65;
}

/* Each answer ends with its link on a line of its own, so they line up down the list. */
.more {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  color: var(--vp-c-brand-1);
  font-size: 15px;
  font-weight: 500;
  text-decoration: none;
}

.more svg {
  width: 15px;
  height: 15px;
  transition: transform 0.2s ease;
}

.more:hover svg {
  transform: translateX(3px);
}

.content > :last-child {
  margin-bottom: 20px;
}

@keyframes faq-open {
  from {
    height: 0;
    opacity: 0;
  }

  to {
    height: var(--reka-accordion-content-height);
    opacity: 1;
  }
}

@keyframes faq-close {
  from {
    height: var(--reka-accordion-content-height);
    opacity: 1;
  }

  to {
    height: 0;
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .content,
  .trigger svg {
    animation: none;
    transition: none;
  }
}
</style>
