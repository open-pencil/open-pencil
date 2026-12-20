import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'

import type { EditorUpdateRoute } from '@/app/cloud/sessions/update'

import preview from '#storybook/preview'

import CloudGuestStatus from './CloudGuestStatus.vue'
import { openStatusPopover, statusToolbarTemplate } from './examples/toolbar'

type Args = {
  canEditSignedIn: boolean
  readOnly: CollaborationReadOnly | null
  updateRoute: EditorUpdateRoute
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Guest Status',
  tags: ['autodocs'],
  args: { canEditSignedIn: true, readOnly: null, updateRoute: 'updater' },
  render: (args) => ({
    components: { CloudGuestStatus },
    setup: () => ({ args }),
    template: statusToolbarTemplate(
      '<CloudGuestStatus :can-edit-signed-in="args.canEditSignedIn" :read-only="args.readOnly" :update-route="args.updateRoute" />',
      'h-60'
    )
  }),
  play: openStatusPopover
})

/** An edit link the guest may only view: signing in lets them edit. */
export const EditLink = meta.story()

/** A view link: nothing more to offer a guest. */
export const ViewLink = meta.story({ args: { canEditSignedIn: false } })

/** The document's owner holds their whole storage allowance, so nobody edits it for now. */
export const StorageFull = meta.story({ args: { readOnly: 'storage-limit' } })

/** A newer version of OpenPencil opened the document to edit; updating lets this one edit again. */
export const UpdateToEdit = meta.story({ args: { readOnly: 'editor-outdated' } })
