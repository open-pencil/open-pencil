import preview from '#storybook/preview'

import AppDropOverlay from './AppDropOverlay.vue'
import type { DropOverlayProps } from './drop-overlay'

const meta = preview.type<{ args: DropOverlayProps }>().meta({
  title: 'Design System/Feedback/Drop Overlay',
  component: AppDropOverlay,
  parameters: { layout: 'centered' }
})

/** A field, such as the chat composer, with images dragged over it. */
function fieldStory(accepts: boolean, label: string) {
  return {
    args: { visible: true, shape: 'field', accepts, label } satisfies DropOverlayProps,
    render: (args: DropOverlayProps) => ({
      components: { AppDropOverlay },
      setup: () => ({ args }),
      template: `
        <div class="relative w-72 rounded-xl border border-border bg-input p-3 text-xs text-muted">
          Describe a change…
          <div class="mt-6 h-6" />
          <AppDropOverlay v-bind="args" />
        </div>
      `
    })
  }
}

export const FieldAccepts = meta.story(fieldStory(true, 'Drop images to attach'))
export const FieldRefuses = meta.story(fieldStory(false, 'Up to 4 images per message'))

export const Surface = meta.story({
  args: { visible: true },
  render: (args) => ({
    components: { AppDropOverlay },
    setup: () => ({ args }),
    template: `<div class="relative h-48 w-80 bg-canvas"><AppDropOverlay v-bind="args" /></div>`
  })
})
