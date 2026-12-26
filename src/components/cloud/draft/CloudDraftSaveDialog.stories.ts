import preview from '#storybook/preview'

import CloudDraftSaveDialog from './CloudDraftSaveDialog.vue'

type Args = { host: string }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Keep This File',
  tags: ['autodocs'],
  args: { host: 'cloud.openpencil.dev' },
  render: (args) => ({
    components: { CloudDraftSaveDialog },
    setup: () => ({ args }),
    template: '<div class="h-80"><CloudDraftSaveDialog :open="true" :host="args.host" /></div>'
  })
})

/** Save without an account on the official server's editor. */
export const Official = meta.story()

/** A team's own server names itself. */
export const SelfHosted = meta.story({ args: { host: 'design.acme.dev' } })
