import { fn } from 'storybook/test'
import { ref } from 'vue'

import { previewDocuments } from '@/components/home/cloud/preview-data'

import preview from '#storybook/preview'

import CloudConflictDialog from './CloudConflictDialog.vue'
import type { ConflictChoice } from './types'

type Args = {
  choice: ConflictChoice
  choices?: readonly ConflictChoice[]
  onConfirm: (choice: ConflictChoice) => void
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Cloud/Conflict Dialog',
  tags: ['autodocs'],
  args: { choice: 'keep-both', onConfirm: fn() },
  render: (args) => ({
    components: { CloudConflictDialog },
    setup: () => ({
      args,
      choice: ref(args.choice),
      mine: {
        previewURL: previewDocuments[2]?.previewURL,
        by: 'You, on this device',
        savedAgo: '12 min ago'
      },
      cloud: { previewURL: previewDocuments[0]?.previewURL, by: 'Ben', savedAgo: '5 min ago' }
    }),
    template: `
      <div class="h-175">
        <CloudConflictDialog :open="true" v-model:choice="choice" document-name="Pricing page" :mine="mine" :cloud="cloud" :choices="args.choices" @confirm="args.onConfirm" />
      </div>`
  })
})

export const KeepBoth = meta.story()
export const ReplaceCloudVersion = meta.story({ args: { choice: 'use-mine' } })
/** A room's own save conflicts: its tab keeps or replaces with it, never discards it. */
export const RoomSave = meta.story({ args: { choices: ['keep-both', 'use-mine'] } })
