<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import type { EditorUpdateRoute } from '@/app/cloud/sessions/update'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import Tip from '@/components/ui/overlay/Tip.vue'
import cloudStatusTheme from '@/theme/cloud/status'

const cloudStatus = tv(cloudStatusTheme)

/**
 * A document opened from a link, beside its name, when it is view only: always for a guest
 * without an account, who may sign in to edit when the link lets people signed in edit, and for
 * anyone while the document's owner holds their whole storage allowance or a newer version of
 * OpenPencil opened it to edit.
 */
const {
  canEditSignedIn = false,
  readOnly = null,
  updateRoute = null
} = defineProps<{
  canEditSignedIn?: boolean
  /** Why the link's document is view only for anyone who could otherwise edit it. */
  readOnly?: CollaborationReadOnly | null
  /** How this editor updates, for a document a newer version opened; null when only its store can. */
  updateRoute?: EditorUpdateRoute
}>()

const emit = defineEmits<{ signIn: []; update: [] }>()

const ui = cloudStatus()
const popover = usePopoverUI({ content: 'w-72 p-3' })
const popoverOpen = ref(false)
const t = useMessages('cloud/editor')
const updates = useMessages('updates')
const label = computed(() => {
  if (readOnly === 'storage-limit') return t.value.statusStorageFull
  if (readOnly === 'editor-outdated') return t.value.statusEditorOutdated
  return t.value.viewOnly
})
const detail = computed(() => {
  if (readOnly === 'storage-limit') return t.value.statusStorageFullDetail
  if (readOnly === 'editor-outdated') {
    return updateRoute
      ? t.value.statusEditorOutdatedDetail
      : t.value.statusEditorOutdatedStoreDetail
  }
  return canEditSignedIn ? t.value.statusGuestCanEditDetail : t.value.statusGuestDetail
})

function act(action: 'signIn' | 'update') {
  popoverOpen.value = false
  if (action === 'signIn') emit('signIn')
  else emit('update')
}
</script>

<template>
  <AppPopoverRoot v-model:open="popoverOpen">
    <Tip :label="label" as-child>
      <PopoverTrigger :class="ui.trigger()" data-state-sync="view" :aria-label="label">
        <icon-lucide-hard-drive v-if="readOnly === 'storage-limit'" class="size-3.5" />
        <icon-lucide-circle-fading-arrow-up
          v-else-if="readOnly === 'editor-outdated'"
          class="size-3.5"
        />
        <icon-lucide-eye v-else class="size-3.5" />
        <span :class="ui.triggerLabel()">{{ label }}</span>
      </PopoverTrigger>
    </Tip>
    <PopoverPortal>
      <PopoverContent side="bottom" align="start" :side-offset="6" :class="popover.content">
        <div :class="ui.header()">
          <span :class="ui.headerIcon()" data-state-sync="view">
            <icon-lucide-hard-drive v-if="readOnly === 'storage-limit'" class="size-4" />
            <icon-lucide-circle-fading-arrow-up
              v-else-if="readOnly === 'editor-outdated'"
              class="size-4"
            />
            <icon-lucide-eye v-else class="size-4" />
          </span>
          <div class="min-w-0">
            <p :class="ui.title()">{{ label }}</p>
            <p :class="ui.detail()">{{ detail }}</p>
          </div>
        </div>
        <div v-if="readOnly === 'editor-outdated' && updateRoute" :class="ui.actions()">
          <AppButton size="sm" color="primary" variant="solid" @click="act('update')">
            {{ updateRoute === 'updater' ? t.updateOpenPencil : updates.reload }}
          </AppButton>
        </div>
        <div v-else-if="canEditSignedIn && !readOnly" :class="ui.actions()">
          <AppButton size="sm" color="primary" variant="solid" @click="act('signIn')">
            {{ t.signInToEdit }}
          </AppButton>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
