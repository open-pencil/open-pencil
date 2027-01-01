<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { uniq } from 'es-toolkit'
import { tv } from 'tailwind-variants'
import { useTemplateRef, watch } from 'vue'

import { portalLayoutTheme } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import BrandMark from '@/components/brand/BrandMark.vue'
import AccountAvatar from '@/components/presence/AccountAvatar.vue'
import { provideSettingsSectionHeading } from '@/components/settings/layout/heading'
import { useButtonUI } from '@/components/ui/button/button'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSkeleton from '@/components/ui/feedback/AppSkeleton.vue'
import { useSkeletonUI } from '@/components/ui/feedback/skeleton'
import { useSideListUI } from '@/components/ui/list/side-list'
import { useScrollOverflow } from '@/components/ui/list/useScrollOverflow'

import type { PortalSection } from '../types'

const portalLayout = tv(portalLayoutTheme)

/**
 * Signed-in Cloud pages: account settings and, for operators, the deployment console. The bar
 * leads back to the editor at the server's root.
 */
const { host, account, sections, active, heading, description } = defineProps<{
  host: string
  account: { id: string; name: string; email: string; image?: string | null }
  sections: PortalSection[]
  active: string
  heading: string
  /** Null while it is still being counted, which keeps its line with a placeholder. */
  description?: string | null
}>()

// The page's heading names its tab, under the site's name (`CloudPortalApp`).
useHead({ title: () => heading })
const emit = defineEmits<{ select: [id: string]; signOut: [] }>()

const ui = portalLayout()
const messages = useMessages('cloud/portal')
// The page's title is its h1, so the sections under it are h2.
provideSettingsSectionHeading('h2')
const { styles: side } = useSideListUI({
  ui: () => ({
    root: ui.nav(),
    group: ui.navGroup(),
    header: ui.navHeader(),
    items: ui.navItems(),
    item: ui.navItem()
  })
})
const groups = () => uniq(sections.map((section) => section.group))
const { styles: editorLink } = useButtonUI({
  variants: () => ({ variant: 'outline', size: 'sm' })
})
const { styles: placeholders } = useSkeletonUI({})
const nav = useTemplateRef<HTMLElement>('nav')
const { overflowing, overflowStart, overflowEnd, scrollTowardHidden } = useScrollOverflow(nav)

// On a narrow page the sections are one row; keep the current one in view, as the editor's tab
// bar keeps its active tab, also once the row starts overflowing.
watch(
  [() => active, overflowing],
  () => {
    nav.value
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { flush: 'post' }
)
</script>

<template>
  <div :class="ui.page()">
    <header :class="ui.bar()">
      <a href="/" :class="ui.barHome()">
        <BrandMark variant="micro" decorative />
        <span :class="ui.barTitle()">{{ messages.productName }}</span>
      </a>
      <span :class="ui.barHost()">{{ host }}</span>
      <div :class="ui.barEnd()">
        <a href="/" :class="editorLink.base">{{ messages.openEditor }}</a>
        <span :class="ui.barHost()">{{ account.email }}</span>
        <AccountAvatar :id="account.id" :name="account.name" :image="account.image" />
        <IconButton :label="messages.signOut" @click="emit('signOut')">
          <icon-lucide-log-out class="size-3.5" />
        </IconButton>
      </div>
    </header>
    <div :class="ui.console()">
      <div :class="ui.navFrame()">
        <nav
          ref="nav"
          :class="side.root"
          :aria-label="messages.productName"
          :data-overflow-start="overflowStart || undefined"
          :data-overflow-end="overflowEnd || undefined"
        >
          <div v-for="group in groups()" :key="group" :class="side.group">
            <div :class="side.header">
              <span :class="side.title">{{ group }}</span>
            </div>
            <div :class="side.items">
              <button
                v-for="section in sections.filter((candidate) => candidate.group === group)"
                :key="section.id"
                type="button"
                :class="side.item"
                :data-active="section.id === active"
                :aria-current="section.id === active ? 'page' : undefined"
                @click="emit('select', section.id)"
              >
                <component :is="section.icon" :class="side.icon" />
                <span :class="side.label">{{ section.label }}</span>
                <span v-if="section.count" :class="side.trailing">{{ section.count }}</span>
              </button>
            </div>
          </div>
        </nav>
        <!-- Pointer affordance only: Tab already reaches every section and scrolls it into view. -->
        <button
          v-if="overflowStart || overflowEnd"
          type="button"
          tabindex="-1"
          aria-hidden="true"
          :class="ui.navScroll()"
          :data-start="!overflowEnd || undefined"
          @click="scrollTowardHidden"
        >
          <icon-lucide-chevron-right data-direction="reading" v-if="overflowEnd" class="size-3.5" />
          <icon-lucide-chevron-left data-direction="reading" v-else class="size-3.5" />
        </button>
      </div>
      <main :class="ui.main()">
        <div :class="ui.mainInner()">
          <header>
            <h1 :class="ui.pageTitle()">{{ heading }}</h1>
            <p v-if="description" :class="ui.pageDescription()">{{ description }}</p>
            <p v-else-if="description === null" :class="[ui.pageDescription(), placeholders.group]">
              <AppSkeleton class="inline-block w-40 align-middle" />
            </p>
          </header>
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>
