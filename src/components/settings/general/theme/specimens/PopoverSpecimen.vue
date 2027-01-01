<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const common = useMessages('common')
const popover = usePopoverUI()
</script>

<template>
  <SpecimenGroup label="header · body · footer">
    <div :class="popover.content" class="w-64">
      <div :class="popover.header">
        <div class="flex items-center justify-between border-b border-border py-1 pe-1 ps-3">
          <span class="text-xs font-semibold">{{ messages.themeSampleHeading }}</span>
          <IconButton :label="common.close"><icon-lucide-x class="size-3.5" /></IconButton>
        </div>
      </div>
      <div :class="popover.body">
        <p class="p-3 text-xs text-muted">{{ messages.themeSampleText }}</p>
      </div>
      <div :class="popover.footer">
        <div class="flex justify-end gap-2 border-t border-border px-3 py-2">
          <AppButton variant="outline" size="xs">{{ common.cancel }}</AppButton>
          <AppButton color="primary" variant="solid" size="xs">{{
            messages.themeSampleAction
          }}</AppButton>
        </div>
      </div>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="body only">
    <div :class="popover.content" class="w-48">
      <div :class="popover.body">
        <p class="p-3 text-xs">{{ messages.themeSampleText }}</p>
      </div>
    </div>
  </SpecimenGroup>
</template>
