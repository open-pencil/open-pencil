import preview from '#storybook/preview'

import AppPlaceholder from './AppPlaceholder.vue'

type PlaceholderStoryArgs = {
  label: string
  description?: string
  fill?: boolean
  size: 'compact' | 'panel' | 'page'
}

const meta = preview.type<{ args: PlaceholderStoryArgs }>().meta({
  title: 'Design System/Feedback/Placeholder',
  args: {
    label: 'No documents yet',
    description: 'Create a document to start working in this space.',
    size: 'panel'
  },
  render: (args) => ({
    components: { AppPlaceholder },
    setup: () => ({ args }),
    template: `
      <div class="flex h-72 w-full bg-canvas text-surface">
        <AppPlaceholder v-bind="args">
          <template #icon>
            <icon-lucide-files class="size-5" />
          </template>
          <template #action>
            <button type="button" class="rounded bg-accent px-3 py-1.5 text-xs font-medium text-white">
              Create document
            </button>
          </template>
        </AppPlaceholder>
      </div>
    `
  })
})

export const Panel = meta.story()

export const Compact = meta.story({
  args: {
    label: 'No results',
    description: undefined,
    fill: false,
    size: 'compact'
  }
})
