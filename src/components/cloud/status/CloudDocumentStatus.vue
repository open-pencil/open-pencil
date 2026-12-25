<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import type { EditorUpdateRoute } from '@/app/cloud/sessions/update'
import type { CloudSyncState } from '@/components/home/cloud/types'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import Tip from '@/components/ui/overlay/Tip.vue'
import cloudStatusTheme from '@/theme/cloud/status'

const cloudStatus = tv(cloudStatusTheme)

/**
 * Where the open Cloud document stands, beside its name: saved, saving, waiting on this device,
 * or needing a choice. Opening it says where the file lives and offers what fits the state.
 */
const {
  state,
  workspace,
  host,
  savedAgo = null,
  viewOnly = false,
  readOnly = null,
  updateRoute = null,
  canManagePlan = false,
  notLive = false,
  canRejoin = false
} = defineProps<{
  state: CloudSyncState
  workspace: string
  host: string
  savedAgo?: string | null
  viewOnly?: boolean
  /**
   * Why a view-only tab views a document it could otherwise edit: its owner holds their whole
   * storage allowance, or a newer version of OpenPencil opened it to edit.
   */
  readOnly?: CollaborationReadOnly | null
  /** How this editor updates, for a document a newer version opened; null when only its store can. */
  updateRoute?: EditorUpdateRoute
  /** The server has a billing portal, where a plan with more storage can be chosen. */
  canManagePlan?: boolean
  /** The server ended this tab's live session; a conflict or failed save still shows first. */
  notLive?: boolean
  /** Whether rejoining loses nothing, which holds once the tab's changes are saved. */
  canRejoin?: boolean
}>()

const emit = defineEmits<{
  share: []
  openWorkspace: []
  resolve: []
  retry: []
  rejoin: []
  managePlan: []
  update: []
}>()

const ui = cloudStatus()
const popoverOpen = ref(false)
/** Every action leads somewhere else, so the popover closes first. */
function act(
  action: 'share' | 'openWorkspace' | 'resolve' | 'retry' | 'rejoin' | 'managePlan' | 'update'
) {
  popoverOpen.value = false
  if (action === 'share') emit('share')
  else if (action === 'managePlan') emit('managePlan')
  else if (action === 'update') emit('update')
  else if (action === 'openWorkspace') emit('openWorkspace')
  else if (action === 'resolve') emit('resolve')
  else if (action === 'rejoin') emit('rejoin')
  else emit('retry')
}
const showsNotLive = computed(
  () => notLive && state !== 'conflict' && state !== 'error' && state !== 'trashed'
)
const syncAttribute = computed(() => {
  if (showsNotLive.value) return 'not-live'
  return viewOnly ? 'view' : state
})
const popover = usePopoverUI({ content: 'w-72 p-3' })
const t = useMessages('cloud/editor')
const updates = useMessages('updates')
/** Why the tab views, once nothing more pressing shows. */
const reason = computed(() => (viewOnly && !showsNotLive.value ? readOnly : null))
const summary = computed(() => {
  const m = t.value
  if (showsNotLive.value) return { label: m.statusNotLive, detail: m.statusNotLiveDetail }
  if (reason.value === 'storage-limit') {
    return { label: m.statusStorageFull, detail: m.statusStorageFullDetail }
  }
  if (reason.value === 'editor-outdated') {
    return {
      label: m.statusEditorOutdated,
      detail: updateRoute ? m.statusEditorOutdatedDetail : m.statusEditorOutdatedStoreDetail
    }
  }
  if (viewOnly) return { label: m.viewOnly, detail: m.statusViewOnlyDetail }
  const summaries: Record<CloudSyncState, { label: string; detail: string }> = {
    synced: {
      label: m.statusSavedTo({ workspace }),
      detail: savedAgo ? m.statusSavedAgo({ time: savedAgo }) : m.statusUpToDate
    },
    uploading: { label: m.statusSaving, detail: m.statusUploadingTo({ workspace }) },
    pending: { label: m.statusSavedOnDevice, detail: m.statusUploadsSoon },
    offline: { label: m.statusSavedOnDevice, detail: m.statusOfflineDetail },
    conflict: { label: m.statusConflict, detail: m.statusConflictDetail },
    error: { label: m.saveFailedHeading, detail: m.statusErrorDetail },
    trashed: { label: m.statusTrashed, detail: m.statusTrashedDetail }
  }
  return summaries[state]
})
</script>

<template>
  <AppPopoverRoot v-model:open="popoverOpen">
    <Tip :label="summary.label" as-child>
      <PopoverTrigger
        :class="ui.trigger()"
        :data-state-sync="syncAttribute"
        :aria-label="summary.label"
      >
        <icon-lucide-unplug v-if="showsNotLive" class="size-3.5" />
        <icon-lucide-hard-drive v-else-if="reason === 'storage-limit'" class="size-3.5" />
        <icon-lucide-circle-fading-arrow-up
          v-else-if="reason === 'editor-outdated'"
          class="size-3.5"
        />
        <icon-lucide-eye v-else-if="viewOnly" class="size-3.5" />
        <icon-lucide-cloud-check v-else-if="state === 'synced'" class="size-3.5" />
        <icon-lucide-loader-circle
          v-else-if="state === 'uploading'"
          class="size-3.5 animate-spin motion-reduce:animate-none"
        />
        <icon-lucide-cloud-off v-else-if="state === 'offline'" class="size-3.5" />
        <icon-lucide-cloud-upload v-else-if="state === 'pending'" class="size-3.5" />
        <icon-lucide-git-compare-arrows v-else-if="state === 'conflict'" class="size-3.5" />
        <icon-lucide-trash-2 v-else-if="state === 'trashed'" class="size-3.5" />
        <icon-lucide-circle-alert v-else class="size-3.5" />
        <span v-if="showsNotLive || viewOnly" :class="ui.triggerLabel()">{{ summary.label }}</span>
        <span v-else-if="state === 'conflict'" :class="ui.triggerLabel()">
          {{ t.statusResolve }}
        </span>
      </PopoverTrigger>
    </Tip>
    <PopoverPortal>
      <PopoverContent side="bottom" align="start" :side-offset="6" :class="popover.content">
        <div :class="ui.header()">
          <span :class="ui.headerIcon()" :data-state-sync="syncAttribute">
            <icon-lucide-unplug v-if="showsNotLive" class="size-4" />
            <icon-lucide-hard-drive v-else-if="reason === 'storage-limit'" class="size-4" />
            <icon-lucide-circle-fading-arrow-up
              v-else-if="reason === 'editor-outdated'"
              class="size-4"
            />
            <icon-lucide-eye v-else-if="viewOnly" class="size-4" />
            <icon-lucide-git-compare-arrows v-else-if="state === 'conflict'" class="size-4" />
            <icon-lucide-circle-alert v-else-if="state === 'error'" class="size-4" />
            <icon-lucide-trash-2 v-else-if="state === 'trashed'" class="size-4" />
            <icon-lucide-cloud-off v-else-if="state === 'offline'" class="size-4" />
            <icon-lucide-cloud class="size-4" v-else />
          </span>
          <div class="min-w-0">
            <p :class="ui.title()">{{ summary.label }}</p>
            <p :class="ui.detail()">{{ summary.detail }}</p>
          </div>
        </div>
        <dl :class="ui.facts()">
          <div :class="ui.fact()">
            <dt>{{ t.workspace }}</dt>
            <dd>{{ workspace }}</dd>
          </div>
          <div :class="ui.fact()">
            <dt>{{ t.server }}</dt>
            <dd>{{ host }}</dd>
          </div>
        </dl>
        <div :class="ui.actions()">
          <AppButton
            v-if="state === 'conflict' && !viewOnly"
            size="sm"
            color="primary"
            variant="solid"
            :class="ui.leadAction()"
            @click="act('resolve')"
          >
            {{ t.statusChooseVersion }}
          </AppButton>
          <AppButton
            v-else-if="reason === 'storage-limit' && canManagePlan"
            size="sm"
            color="primary"
            variant="solid"
            :class="ui.leadAction()"
            @click="act('managePlan')"
          >
            {{ t.statusManagePlan }}
          </AppButton>
          <AppButton
            v-else-if="reason === 'editor-outdated' && updateRoute"
            size="sm"
            color="primary"
            variant="solid"
            :class="ui.leadAction()"
            @click="act('update')"
          >
            {{ updateRoute === 'updater' ? t.updateOpenPencil : updates.reload }}
          </AppButton>
          <AppButton
            v-else-if="showsNotLive && canRejoin"
            size="sm"
            color="primary"
            variant="solid"
            :class="ui.leadAction()"
            @click="act('rejoin')"
          >
            {{ t.statusRejoin }}
          </AppButton>
          <AppButton
            v-else-if="(state === 'error' || state === 'trashed') && !viewOnly"
            size="sm"
            variant="outline"
            :class="ui.leadAction()"
            @click="act('retry')"
          >
            {{ t.tryAgain }}
          </AppButton>
          <AppButton size="sm" variant="outline" @click="act('share')">
            <template #leading><icon-lucide-user-plus class="size-3.5" /></template>
            {{ t.share }}
          </AppButton>
          <AppButton size="sm" variant="ghost" @click="act('openWorkspace')">{{
            t.statusOpenWorkspace
          }}</AppButton>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
