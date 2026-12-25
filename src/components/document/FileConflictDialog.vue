<script setup lang="ts">
import { useFocus } from '@vueuse/core'
import { useTemplateRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { answerConflictPrompt, conflictPrompt } from '@/app/document/io/save/conflict/prompt'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlertDialogRoot from '@/components/ui/dialog/AppAlertDialogRoot.vue'
import AppDialogFooter from '@/components/ui/dialog/AppDialogFooter.vue'
import AppDialogHeader from '@/components/ui/dialog/AppDialogHeader.vue'
import { useHeldContent } from '@/components/ui/overlay/held'
import { documentCloseUI, documentCloseButtonUI } from '@/theme/document/close'

const files = useMessages('files')
const common = useMessages('common')
const cancelButton = useTemplateRef('cancelButton')
const prompt = useHeldContent(conflictPrompt)

// Either other answer loses somebody's changes, so Return starts on Cancel.
useFocus(cancelButton, { initialValue: true, preventScroll: true })

function updateOpen(open: boolean) {
  if (!open) answerConflictPrompt('cancel')
}
</script>

<template>
  <AppAlertDialogRoot :open="conflictPrompt !== null" @update:open="updateOpen">
    <AppDialogHeader
      :heading="files.replaceChangedFile({ name: prompt?.documentName ?? '' })"
      :description="files.replaceChangedFileDescription"
      :show-close="false"
      :ui="documentCloseUI"
    />
    <AppDialogFooter :ui="documentCloseUI">
      <template #start>
        <AppButton color="neutral" variant="ghost" @click="answerConflictPrompt('reload')">
          {{ files.reloadFile }}
        </AppButton>
      </template>
      <AppButton
        ref="cancelButton"
        color="neutral"
        variant="outline"
        :ui="documentCloseButtonUI"
        @click="answerConflictPrompt('cancel')"
      >
        {{ common.cancel }}
      </AppButton>
      <AppButton
        color="primary"
        variant="solid"
        :ui="documentCloseButtonUI"
        @click="answerConflictPrompt('replace')"
      >
        {{ files.replaceFile }}
      </AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
