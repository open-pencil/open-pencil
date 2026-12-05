import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import Pill from './examples/Pill.vue'

const meta = {
  title: 'App/Editor/Workspace Pill',
  component: Pill,
  parameters: {
    docs: {
      description: {
        component:
          "The pill of the canvas-only layout. Hiding the UI shows the way back to the panels; preview says so, pauses and plays the page's motion when it has some, resets the controls and the motion, and leaves preview."
      }
    }
  }
} satisfies Meta<typeof Pill>

export default meta
type Story = StoryObj<typeof meta>

export const States: Story = {}

export const ResetAndLeave: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const pill = within(
      canvasElement.querySelector<HTMLElement>('[data-test-id="pill-preview"]') ?? canvasElement
    )
    await userEvent.click(pill.getByRole('button', { name: 'Reset' }))
    await userEvent.click(pill.getByRole('button', { name: /Leave preview/ }))
    await waitFor(() => expect(canvas.getByText('leave')).toBeVisible())
  }
}

export const PauseAndPlayMotion: Story = {
  play: async ({ canvasElement }) => {
    const pill = within(
      canvasElement.querySelector<HTMLElement>('[data-test-id="pill-with-motion"]') ?? canvasElement
    )
    await userEvent.click(pill.getByRole('button', { name: 'Pause motion' }))
    await waitFor(() => expect(pill.getByRole('button', { name: 'Play motion' })).toBeVisible())
  }
}
