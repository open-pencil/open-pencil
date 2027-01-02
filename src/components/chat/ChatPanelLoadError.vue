<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { confirmAppExit } from '@/app/document/close/exit'
import { announceReload } from '@/app/shell/reload'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

const messages = useMessages('ai')
const updates = useMessages('updates')

async function reload() {
  if (!(await confirmAppExit())) return
  await announceReload({ asks: false })
  window.location.reload()
}
</script>

<template>
  <AppPlaceholder role="alert" :label="messages.chatLoadFailed" :fill="false" size="compact">
    <template #action>
      <AppButton size="xs" variant="outline" @click="reload">
        {{ updates.reload }}
      </AppButton>
    </template>
  </AppPlaceholder>
</template>
