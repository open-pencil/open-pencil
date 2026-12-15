import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import type { ConnectorLineType, StrokeCap } from '@open-pencil/scene-graph'

import preview from '#storybook/preview'

import ConnectorControls from './ConnectorControls.vue'

const meta = preview.meta({
  title: 'App/Editor/Properties/Connector',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          "A selected connector's line type and the caps at its ends, as the Design panel shows them."
      }
    }
  },
  render: () => ({
    components: { ConnectorControls },
    setup() {
      const lineType = ref<ConnectorLineType>('ELBOWED')
      const startCap = ref<StrokeCap>('NONE')
      const endCap = ref<StrokeCap>('ARROW_LINES')
      return { lineType, startCap, endCap }
    },
    template: `
      <div class="w-60 bg-panel p-4">
        <ConnectorControls
          :line-type="lineType"
          :start-cap="startCap"
          :end-cap="endCap"
          @update:line-type="lineType = $event"
          @update:start-cap="startCap = $event"
          @update:end-cap="endCap = $event"
        />
      </div>`
  })
})

export const Default = meta.story()

export const PicksACap = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('combobox', { name: 'End point' }))
    await userEvent.click(within(document.body).getByRole('option', { name: 'Circle arrow' }))
    await expect(canvas.getByRole('combobox', { name: 'End point' })).toHaveTextContent(
      'Circle arrow'
    )
  }
})
