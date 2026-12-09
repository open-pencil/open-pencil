import { expect, within } from 'storybook/test'

import preview from '#storybook/preview'

import NavigationStates from './examples/States.vue'

const meta = preview.meta({
  title: 'App/Editor/Navigation',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: 'Page list, Layers/Assets segmented tabs, and document TabBar theme states.'
      }
    }
  },
  component: NavigationStates
})

export const Dark = meta.story({
  globals: { theme: 'dark' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByLabelText('Active')).toHaveAttribute('data-active')
    await expect(canvas.getByLabelText('Dragging')).toHaveAttribute('data-dragging')
    await expect(canvas.getByLabelText('Drop before')).toHaveAttribute(
      'data-drop-position',
      'before'
    )
    await expect(canvas.getByLabelText('Active tab')).toHaveAttribute('data-active')
  }
})

export const Light = meta.story({
  globals: { theme: 'light' }
})
