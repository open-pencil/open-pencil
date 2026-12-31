<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import { useSideListUI } from '@/components/ui/list/side-list'

import SpecimenGroup from './SpecimenGroup.vue'

/** A side list is drawn by the view that owns its places; this is its parts in that arrangement. */
const messages = useMessages('settings')
const { classes: list } = useSideListUI()
</script>

<template>
  <SpecimenGroup label="groups · items · footer">
    <div class="h-72 overflow-hidden rounded border border-border">
      <nav :class="list.root" :aria-label="messages.themeSampleLabel">
        <div :class="list.scroll">
          <div :class="list.group">
            <button type="button" :class="list.item" data-active="true">
              <icon-lucide-clock :class="list.icon" />
              <span :class="list.label">{{ messages.themeSampleOption({ number: 1 }) }}</span>
            </button>
          </div>
          <div :class="list.group">
            <div :class="list.header">
              <span :class="list.title">{{ messages.themeSampleHeading }}</span>
              <div :class="list.actions">
                <IconButton :label="messages.themeSampleAction"
                  ><icon-lucide-plus class="size-3.5"
                /></IconButton>
              </div>
            </div>
            <div :class="list.items">
              <button type="button" :class="list.item">
                <icon-lucide-layers :class="list.icon" />
                <span :class="list.label">{{ messages.themeSampleOption({ number: 2 }) }}</span>
                <span :class="list.trailing">12</span>
              </button>
              <button type="button" :class="list.item">
                <icon-lucide-layers :class="list.icon" />
                <span :class="list.label">{{ messages.themeSampleOption({ number: 3 }) }}</span>
                <span :class="list.trailing"
                  ><icon-lucide-circle-alert :class="list.attention"
                /></span>
              </button>
            </div>
          </div>
        </div>
        <div :class="list.footer">
          <button type="button" :class="list.item">
            <icon-lucide-settings :class="list.icon" />
            <span :class="list.label">{{ messages.themeSampleAction }}</span>
          </button>
        </div>
      </nav>
    </div>
  </SpecimenGroup>
</template>
