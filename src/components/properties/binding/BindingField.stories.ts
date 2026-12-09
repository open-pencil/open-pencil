import { expect, userEvent, within } from 'storybook/test'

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
    const page = within(canvasElement.ownerDocument.body)
    const detachField = canvas.getByLabelText('Detach bound field')
    await expect(detachField).toHaveAttribute('data-bound')

    await userEvent.click(detachField)
    const detachInput = canvas.getByRole('spinbutton', { name: 'Detach bound field' })
    await expect(detachInput).toBeVisible()
    await expect(detachField).toHaveAttribute('data-bound')

    await userEvent.clear(detachInput)
    await userEvent.type(detachInput, '32')
    await expect(detachField).toHaveAttribute('data-unbound')
    await userEvent.keyboard('{Escape}')
    await expect(canvas.getByLabelText('Detach bound field')).toHaveAttribute('data-bound')

    const unboundField = canvas.getByLabelText('Unbound field')
    const trigger = within(unboundField).getByRole('button', { name: 'Apply variable' })
    await userEvent.click(trigger)
    const search = page.getByPlaceholderText('Search variables')
    await expect(search).toBeVisible()
    await userEvent.type(search, 'lg')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(canvas.getByLabelText('Unbound field')).toHaveAttribute('data-bound')
  }
})
