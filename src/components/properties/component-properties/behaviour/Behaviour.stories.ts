import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import BehaviourListing from './examples/Listing.vue'
import BehaviourStates from './examples/States.vue'

const meta = {
  title: 'App/Editor/Properties/Behaviour',
  component: BehaviourStates,
  tags: ['autodocs'],
  parameters: {
    // The page shows one Behaviour section per demo; the editor only ever shows one.
    a11y: { config: { rules: [{ id: 'landmark-unique', enabled: false }] } },
    docs: {
      description: {
        component:
          'The behaviour of a main component: the control it acts as in preview, the properties that hold its values, and the layers that are its parts.'
      }
    }
  }
} satisfies Meta<typeof BehaviourStates>

export default meta
type Story = StoryObj<typeof meta>

export const States: Story = {}

export const AddBehaviour: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(canvas.getByRole('button', { name: 'Add behaviour' }))
    await userEvent.click(await page.findByRole('option', { name: /Slider/ }))
    await waitFor(() => expect(canvas.getByText('add slider')).toBeVisible())
  }
}

export const MapState: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(canvas.getByRole('combobox', { name: 'Pressed state' }))
    await userEvent.click(await page.findByRole('option', { name: 'None' }))
    await waitFor(() => expect(canvas.getByText('pressed → default')).toBeVisible())
  }
}

export const CreateMissing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The textarea and the slider each have something left to bind.
    const [textarea] = canvas.getAllByRole('status')
    await expect(textarea).toHaveTextContent('Still needed: Text.')
    await userEvent.click(canvas.getByRole('button', { name: 'Add text layer' }))
    await waitFor(() => expect(canvas.getByText('create text Text for value')).toBeVisible())
  }
}

export const RecommendTitle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const note = canvasElement.querySelector('[data-property="behaviour-recommended"]')
    await expect(note).toHaveTextContent('Recommended: Title.')
    // A recommendation never keeps the dialog from being ready.
    await expect(canvas.getAllByText('Ready')).toHaveLength(2)
  }
}

/** The row a status line's name leads to, in the same Behaviour section as the name. */
function rowOf(name: HTMLElement, selector: string) {
  return name.closest('[data-property="behaviour"]')?.querySelector(selector)
}

export const GoToMissingRow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The slider still needs its thumb: its name in the line leads to the Thumb field.
    const name = canvas.getByRole('button', { name: 'Thumb' })
    await userEvent.click(name)
    const thumb = rowOf(name, '[data-row="thumb"]')
    await waitFor(() => expect(thumb?.contains(document.activeElement)).toBe(true))
  }
}

export const GoToFoldedRow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The menu's states sit under More options, which opens on the way to them.
    const [, , menu] = canvas.getAllByRole('status')
    await expect(menu).toHaveTextContent('Still needed: Content and States.')
    const name = within(menu).getByRole('button', { name: 'States' })
    await userEvent.click(name)
    await waitFor(() =>
      expect(
        rowOf(name, '[data-property="behaviour-states"]')?.contains(document.activeElement)
      ).toBe(true)
    )
  }
}

export const GoToRecommendedRow: Story = {
  play: async ({ canvasElement }) => {
    const note = canvasElement.querySelector<HTMLElement>('[data-property="behaviour-recommended"]')
    if (!note) throw new Error('No recommendation')
    const name = within(note).getByRole('button', { name: 'Title' })
    await userEvent.click(name)
    const title = rowOf(name, '[data-row="title"]')
    await waitFor(() => expect(title?.contains(document.activeElement)).toBe(true))
  }
}

export const ListingRole: Story = {
  render: () => ({ components: { BehaviourListing }, template: '<BehaviourListing />' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    const [label] = canvas.getAllByRole('combobox', { name: 'Role' })
    await expect(label).toHaveTextContent('Label')
    await userEvent.click(label)
    await userEvent.click(await page.findByRole('option', { name: 'Separator' }))
    await waitFor(() => expect(canvas.getByText('label → separator')).toBeVisible())
    await expect(label).toHaveTextContent('Separator')
  }
}
