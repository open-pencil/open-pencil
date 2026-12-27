import { expect, userEvent, waitFor, within } from 'storybook/test'

import preview from '#storybook/preview'

import BindingFieldStates from './examples/States.vue'

const meta = preview.meta({
  title: 'App/Editor/Properties/Binding Field',
  component: BindingFieldStates,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'App-private binding skins for quiet fields, variable identity pills, hover affordances, and the variable picker.'
      }
    }
  }
})

export const PickerActions = meta.story()

export const StateMatrix = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Editing a bound field is covered with the browser's own keyboard, which a play function's
    // synthetic keys outrun, in tests/e2e/storybook/binding-actions.spec.ts.
    await expect(canvas.getByLabelText('Detach bound field')).toHaveAttribute('data-bound')

    const unboundField = canvas.getByLabelText('Unbound field')
    const trigger = within(unboundField).getByRole('button', { name: 'Apply variable' })
    await userEvent.click(trigger)
    // The examples keep another picker open, so search inside the one this trigger opened.
    const picker = await waitFor(() => {
      const id = trigger.getAttribute('aria-controls')
      const content = id ? canvasElement.ownerDocument.getElementById(id) : null
      if (!content) throw new Error('The variable picker did not open')
      return content
    })
    const search = within(picker).getByPlaceholderText('Search variables')
    await waitFor(() => expect(search).toBeVisible())
    await userEvent.type(search, 'lg')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(canvas.getByLabelText('Unbound field')).toHaveAttribute('data-bound')
  }
})
