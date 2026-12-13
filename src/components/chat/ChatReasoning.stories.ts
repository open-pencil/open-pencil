import type { ReasoningDisplay } from '@/app/settings/preferences/store'

import preview from '#storybook/preview'

import ChatReasoning from './ChatReasoning.vue'

interface Args {
  text: string
  thinkingLabel: string
  reasoningLabel: string
  streaming: boolean
  display: ReasoningDisplay
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Chat/Reasoning',
  component: ChatReasoning,
  args: {
    text: 'I’ll inspect the selected frame, compare its spacing, and arrange the summary cards.\n\nThe layout should keep a consistent **24 px gap**.',
    thinkingLabel: 'Thinking…',
    reasoningLabel: 'Reasoning',
    streaming: false,
    display: 'collapsed'
  },
  render: (args) => ({
    components: { ChatReasoning },
    setup: () => ({ args }),
    template: '<div class="w-80"><ChatReasoning v-bind="args" /></div>'
  })
})
export const Collapsed = meta.story()
export const Expanded = meta.story({ args: { display: 'expanded' } })
export const WhileThinking = meta.story({ args: { display: 'while-thinking', streaming: true } })
