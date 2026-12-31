<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { computed, useTemplateRef } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { animationsEnabled } from '@/app/shell/motion'
import { usePermissionQuestions } from '@/app/shell/permission/questions'
import { MAX_PAGE_HEIGHT, usePermissionWindow } from '@/app/shell/permission/window'
import { activeTheme, useAppTheme } from '@/app/shell/theme'
import { provideThemeComponents } from '@/app/shell/theme/components'
import PermissionQuestion from '@/components/permission/PermissionQuestion.vue'

const t = useMessages('permission')
const { locale } = useLocale()

useHead({
  title: () => t.value.requestTitle,
  htmlAttrs: {
    lang: locale,
    'data-motion': computed(() => (animationsEnabled.value ? 'full' : 'off'))
  }
})
useAppTheme()
provideThemeComponents(() => activeTheme.value.components)

const { questions, answer } = usePermissionQuestions()
const current = computed(() => questions.value[0] ?? null)

const shown = useTemplateRef<InstanceType<typeof PermissionQuestion>>('shown')
usePermissionWindow(
  () => shown.value?.$el,
  () => current.value?.id ?? null
)

function answerCurrent(option: string | null) {
  if (current.value) void answer(current.value.id, option)
}
</script>

<template>
  <PermissionQuestion
    v-if="current"
    ref="shown"
    :key="current.id"
    :question="current"
    :waiting="questions.length - 1"
    :style="{ '--permission-max-height': `${MAX_PAGE_HEIGHT}px` }"
    @answer="answerCurrent"
  />
</template>
