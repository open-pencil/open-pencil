import { useArgs } from 'storybook/preview-api'
import { expect, userEvent, within } from 'storybook/test'

import preview from '#storybook/preview'

import AppCombobox from './AppCombobox.vue'

const models = [
  {
    value: 'anthropic/claude-sonnet-5.5',
    label: 'Claude Sonnet 5.5',
    meta: 'Recommended',
    group: 'Recommended'
  },
  {
    value: 'openai/gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    meta: 'Latest',
    group: 'Latest'
  },
  {
    value: 'google/gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    meta: 'Latest',
    group: 'Latest'
  },
  {
    value: 'deepseek/deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    group: 'All models'
  },
  {
    value: 'z-ai/glm-5.3-flash',
    label: 'GLM-5.3 Flash',
    group: 'All models'
  }
]

type AppComboboxStoryArgs = {
  modelValue: string
  options: Array<{
    value: string
    label: string
    meta?: string
    group?: string
  }>
  label: string
  placeholder: string
  searchPlaceholder: string
  emptyLabel: string
  disabled: boolean
  resultLimit: number
}

const meta = preview.type<{ args: AppComboboxStoryArgs }>().meta({
  title: 'Design System/Selection/Combobox',
  component: AppCombobox,
  parameters: { layout: 'centered' },
  render: (args) => {
    // The selection is the story's arg, so Controls shows what the keyboard picks and back.
    const [, updateArgs] = useArgs<AppComboboxStoryArgs>()
    return {
      components: { AppCombobox },
      setup: () => ({ args, select: (modelValue: string) => updateArgs({ modelValue }) }),
      template: `
        <div class="w-80 bg-canvas p-6 text-surface">
          <AppCombobox v-bind="args" @update:model-value="select" />
          <p class="mt-3 font-mono text-3xs text-muted">{{ args.modelValue }}</p>
        </div>
      `
    }
  },
  args: {
    modelValue: 'anthropic/claude-sonnet-5.5',
    options: models,
    label: 'Model',
    placeholder: 'Select a model',
    searchPlaceholder: 'Search models…',
    emptyLabel: 'No matching models',
    disabled: false,
    resultLimit: 100
  }
})

export const Default = meta.story()

export const KeyboardSelection = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Model' }))
    const body = within(document.body)
    const search = body.getByRole('combobox', { name: 'Search models…' })
    await userEvent.type(search, 'gemni')
    await expect(body.getByRole('option', { name: /Gemini 3\.8 Flash/ })).toBeVisible()
    await expect(body.queryByRole('option', { name: /Claude Sonnet 5/ })).not.toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(canvas.getByText('google/gemini-3.8-flash')).toBeVisible()
  }
})
export const Disabled = meta.story({ args: { disabled: true } })
export const Empty = meta.story({ args: { options: [] } })
export const LongLabels = meta.story({
  args: {
    options: [
      ...models,
      {
        value: 'provider/an-unusually-long-model-identifier-for-testing-overflow',
        label: 'An unusually long model name for testing overflow behavior',
        group: 'All models'
      }
    ]
  }
})
