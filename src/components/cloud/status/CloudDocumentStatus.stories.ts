import IconSettings from '~icons/lucide/settings'

import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'

import type { EditorUpdateRoute } from '@/app/cloud/sessions/update'
import type { CloudSyncState } from '@/components/home/cloud/types'
import IconButton from '@/components/ui/button/IconButton.vue'

import preview from '#storybook/preview'

import CloudDocumentStatus from './CloudDocumentStatus.vue'
import { openStatusPopover, statusToolbarTemplate } from './examples/toolbar'

type Args = {
  state: CloudSyncState
  viewOnly: boolean
  readOnly: CollaborationReadOnly | null
  updateRoute: EditorUpdateRoute
  canManagePlan: boolean
  savedAgo: string | null
  notLive: boolean
  canRejoin: boolean
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Document Status',
  tags: ['autodocs'],
  args: {
    state: 'synced',
    viewOnly: false,
    readOnly: null,
    updateRoute: 'updater',
    canManagePlan: false,
    savedAgo: 'just now',
    notLive: false,
    canRejoin: false
  },
  render: (args) => ({
    components: { CloudDocumentStatus, IconButton, IconSettings },
    setup: () => ({ args }),
    template: statusToolbarTemplate(
      `<CloudDocumentStatus :state="args.state" :view-only="args.viewOnly" :read-only="args.readOnly" :update-route="args.updateRoute" :can-manage-plan="args.canManagePlan" :not-live="args.notLive" :can-rejoin="args.canRejoin" :saved-ago="args.savedAgo" workspace="Design team" host="cloud.openpencil.dev" />
          <IconButton label="Settings"><IconSettings class="size-3.5" /></IconButton>`,
      'h-80'
    )
  }),
  play: openStatusPopover
})

export const Saved = meta.story()
export const Saving = meta.story({ args: { state: 'uploading' } })
export const Offline = meta.story({ args: { state: 'offline' } })
export const NeedsAChoice = meta.story({ args: { state: 'conflict' } })
export const CouldNotSave = meta.story({ args: { state: 'error' } })
export const InTrash = meta.story({ args: { state: 'trashed' } })
export const ViewOnly = meta.story({ args: { viewOnly: true } })
export const StorageFull = meta.story({
  args: { viewOnly: true, readOnly: 'storage-limit', canManagePlan: true }
})
/** A newer version of OpenPencil opened the document to edit; updating lets this one edit again. */
export const UpdateToEdit = meta.story({ args: { viewOnly: true, readOnly: 'editor-outdated' } })
/** The same in a package whose store delivers updates, so it says where to update instead. */
export const UpdateFromStore = meta.story({
  args: { viewOnly: true, readOnly: 'editor-outdated', updateRoute: null }
})
export const NotLive = meta.story({ args: { notLive: true, canRejoin: true } })
