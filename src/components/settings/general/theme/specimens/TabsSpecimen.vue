<script setup lang="ts">
import { ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  AppTabsContent,
  AppTabsHeading,
  AppTabsList,
  AppTabsRoot,
  AppTabsTrigger
} from '@/components/ui/tabs'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const horizontal = ref('first')
const vertical = ref('first')
</script>

<template>
  <SpecimenGroup label="horizontal" layout="column">
    <AppTabsRoot v-model="horizontal" class="w-full rounded border border-border">
      <AppTabsList :label="messages.themeSampleLabel">
        <AppTabsTrigger value="first">{{
          messages.themeSampleOption({ number: 1 })
        }}</AppTabsTrigger>
        <AppTabsTrigger value="second">{{
          messages.themeSampleOption({ number: 2 })
        }}</AppTabsTrigger>
        <AppTabsTrigger value="third" disabled>{{
          messages.themeSampleOption({ number: 3 })
        }}</AppTabsTrigger>
      </AppTabsList>
      <AppTabsContent value="first">
        <p class="p-3 text-xs text-muted">{{ messages.themeSampleText }}</p>
      </AppTabsContent>
    </AppTabsRoot>
  </SpecimenGroup>
  <SpecimenGroup label="vertical · heading · leading · trailing" layout="column">
    <AppTabsRoot
      v-model="vertical"
      orientation="vertical"
      class="w-full rounded border border-border"
    >
      <AppTabsList :label="messages.themeSampleLabel">
        <AppTabsHeading>{{ messages.themeSampleHeading }}</AppTabsHeading>
        <AppTabsTrigger value="first">
          <template #leading><icon-lucide-settings class="size-3.5" /></template>
          {{ messages.themeSampleOption({ number: 1 }) }}
        </AppTabsTrigger>
        <AppTabsTrigger value="second">
          <template #leading><icon-lucide-palette class="size-3.5" /></template>
          {{ messages.themeSampleOption({ number: 2 }) }}
          <template #trailing><icon-lucide-circle-alert class="size-3.5 text-warning" /></template>
        </AppTabsTrigger>
        <AppTabsTrigger value="third" disabled>
          <template #leading><icon-lucide-lock class="size-3.5" /></template>
          {{ messages.themeSampleOption({ number: 3 }) }}
        </AppTabsTrigger>
      </AppTabsList>
      <AppTabsContent value="first">
        <p class="p-3 text-xs text-muted">{{ messages.themeSampleText }}</p>
      </AppTabsContent>
    </AppTabsRoot>
  </SpecimenGroup>
</template>
