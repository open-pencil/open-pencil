import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import type { SpecMark } from '@open-pencil/core'
import type { SpecBlockType } from '@open-pencil/core/specs'

import SpecControls from './SpecControls.vue'

const meta = {
  title: 'App/Editor/Properties/Spec',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          "The block of a spec being typed into, as the Design panel formats it: its type, and its selected words' bold, italic, strikethrough, and code."
      }
    }
  },
  render: () => ({
    components: { SpecControls },
    setup() {
      const blockType = ref<SpecBlockType | null>('paragraph')
      const marks = ref<SpecMark[]>(['bold'])
      const toggle = (mark: SpecMark) => {
        marks.value = marks.value.includes(mark)
          ? marks.value.filter((item) => item !== mark)
          : [...marks.value, mark]
      }
      return { blockType, marks, toggle }
    },
    template: `
      <div class="w-60 bg-panel p-4">
        <SpecControls
          :block-type="blockType"
          :marks="marks"
          @update:block-type="blockType = $event"
          @toggle="toggle"
        />
      </div>`
  })
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const ToggleMarksAndTurnInto: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const bold = canvas.getByRole('button', { name: /Bold/ })
    await expect(bold).toHaveAttribute('aria-pressed', 'true')
    const code = canvas.getByRole('button', { name: 'Code' })
    await userEvent.click(code)
    await expect(code).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(canvas.getByRole('combobox', { name: 'Block' }))
    await userEvent.click(within(document.body).getByRole('option', { name: 'Heading 2' }))
    await expect(canvas.getByRole('combobox', { name: 'Block' })).toHaveTextContent('Heading 2')
  }
}
