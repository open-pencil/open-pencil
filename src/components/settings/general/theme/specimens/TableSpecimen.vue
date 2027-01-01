<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import {
  AppTable,
  AppTableBody,
  AppTableCell,
  AppTableEmpty,
  AppTableHead,
  AppTableHeader,
  AppTablePagination,
  AppTablePlaceholder,
  AppTableRow
} from '@/components/ui/table'

import SpecimenGroup from './SpecimenGroup.vue'

const COLUMNS = [{ id: 'name' }, { id: 'value' }, { id: 'actions', actions: true }] as const

const messages = useMessages('settings')
const common = useMessages('common')
const commands = useMessages('commands')
const rows = computed(() =>
  [1, 2, 3].map((number) => ({
    id: number,
    name: messages.value.themeSampleOption({ number }),
    value: messages.value.themeSampleValue
  }))
)
</script>

<template>
  <SpecimenGroup label="rows · pagination" layout="column">
    <AppTable :label="messages.themeSampleLabel" class="w-full">
      <AppTableHeader>
        <AppTableRow>
          <AppTableHead>{{ messages.themeSampleLabel }}</AppTableHead>
          <AppTableHead>{{ messages.themeSampleValue }}</AppTableHead>
          <AppTableHead label-hidden>{{ messages.themeSampleAction }}</AppTableHead>
        </AppTableRow>
      </AppTableHeader>
      <AppTableBody>
        <AppTableRow v-for="row in rows" :key="row.id">
          <AppTableCell>{{ row.name }}</AppTableCell>
          <AppTableCell class="text-muted">{{ row.value }}</AppTableCell>
          <AppTableCell class="text-end">
            <AppButton variant="outline" size="xs">{{ messages.themeSampleAction }}</AppButton>
          </AppTableCell>
        </AppTableRow>
      </AppTableBody>
      <template #footer>
        <AppTablePagination
          range="1–3"
          :can-previous="false"
          can-next
          :previous-label="commands.previousPage"
          :next-label="commands.nextPage"
        />
      </template>
    </AppTable>
  </SpecimenGroup>
  <SpecimenGroup label="refresh" layout="column">
    <AppTable :label="messages.themeSampleLabel" loading="refresh" class="w-full">
      <AppTableBody refreshing>
        <AppTableRow v-for="row in rows.slice(0, 2)" :key="row.id">
          <AppTableCell>{{ row.name }}</AppTableCell>
          <AppTableCell class="text-muted">{{ row.value }}</AppTableCell>
        </AppTableRow>
      </AppTableBody>
    </AppTable>
  </SpecimenGroup>
  <SpecimenGroup label="loading" layout="column">
    <AppTable :label="messages.themeSampleLabel" loading="first" class="w-full">
      <AppTablePlaceholder :columns="COLUMNS" />
    </AppTable>
  </SpecimenGroup>
  <SpecimenGroup label="empty" layout="column">
    <AppTable :label="messages.themeSampleLabel" class="w-full">
      <AppTableBody>
        <AppTableEmpty :colspan="2">
          <AppPlaceholder :label="common.noResults" size="compact" :fill="false" />
        </AppTableEmpty>
      </AppTableBody>
    </AppTable>
  </SpecimenGroup>
</template>
