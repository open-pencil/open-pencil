<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelToolbar from '@/components/ui/panel/PanelToolbar.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="toggles">
    <PanelToolbar :label="messages.themeSampleLabel">
      <IconButton toggle active :label="messages.themeSampleOption({ number: 1 })"
        ><icon-lucide-bold class="size-3.5"
      /></IconButton>
      <IconButton toggle :label="messages.themeSampleOption({ number: 2 })"
        ><icon-lucide-italic class="size-3.5"
      /></IconButton>
      <IconButton toggle :label="messages.themeSampleOption({ number: 3 })"
        ><icon-lucide-underline class="size-3.5"
      /></IconButton>
      <IconButton toggle disabled :label="messages.themeSampleOption({ number: 4 })"
        ><icon-lucide-strikethrough class="size-3.5"
      /></IconButton>
    </PanelToolbar>
  </SpecimenGroup>
</template>
