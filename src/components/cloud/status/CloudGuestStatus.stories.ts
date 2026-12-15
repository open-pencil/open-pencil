import preview from '#storybook/preview'

import CloudGuestStatus from './CloudGuestStatus.vue'
import { openStatusPopover, statusToolbarTemplate } from './examples/toolbar'

type Args = { canEditSignedIn: boolean; atStorageLimit: boolean }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Guest Status',
  tags: ['autodocs'],
  args: { canEditSignedIn: true, atStorageLimit: false },
  render: (args) => ({
    components: { CloudGuestStatus },
    setup: () => ({ args }),
    template: statusToolbarTemplate(
      '<CloudGuestStatus :can-edit-signed-in="args.canEditSignedIn" :at-storage-limit="args.atStorageLimit" />',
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
export const StorageFull = meta.story({ args: { atStorageLimit: true } })
