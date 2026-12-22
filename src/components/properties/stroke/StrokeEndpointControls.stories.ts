import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import type { StrokeCap } from '@open-pencil/scene-graph'
import type { StrokeEndpoints } from '@open-pencil/vue/controls/stroke'

import preview from '#storybook/preview'

import StrokeEndpointControls from './StrokeEndpointControls.vue'

const meta = preview.meta({
  title: 'App/Editor/Properties/Stroke End Points',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          "The caps at a stroke's ends: one for each end of an open path, with a swap, or one for every end of branched and separate paths."
      }
    }
  }
})

const story = (initial: StrokeEndpoints) => () => ({
  components: { StrokeEndpointControls },
  setup() {
    const endpoints = ref(initial)
    const set = (side: 'start' | 'end', cap: StrokeCap) => {
      const pair = endpoints.value
      if (pair.kind === 'pair') endpoints.value = { ...pair, [side]: cap, canSwap: true }
    }
    const swap = () => {
      const pair = endpoints.value
      if (pair.kind === 'pair') endpoints.value = { ...pair, start: pair.end, end: pair.start }
    }
    return { endpoints, set, swap }
  },
  template: `
    <div class="w-60 bg-panel p-4">
      <StrokeEndpointControls
        :endpoints="endpoints"
        @set="set"
        @set-all="endpoints = { kind: 'all', cap: $event }"
        @swap="swap"
      />
    </div>`
})

export const Default = meta.story({
  render: story({ kind: 'pair', start: 'ROUND', end: 'ARROW_LINES', canSwap: true })
})

export const Mixed = meta.story({
  render: story({ kind: 'pair', canSwap: true })
})

export const EveryEnd = meta.story({
  render: story({ kind: 'all', cap: 'SQUARE' })
})

export const Swaps = meta.story({
  render: story({ kind: 'pair', start: 'ROUND', end: 'ARROW_LINES', canSwap: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Swap start and end points' }))
    await expect(canvas.getByRole('combobox', { name: 'Start point' })).toHaveTextContent(
      'Line arrow'
    )
    await expect(canvas.getByRole('combobox', { name: 'End point' })).toHaveTextContent('Round')
  }
})
