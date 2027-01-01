import preview from '#storybook/preview'

import CanvasRootExample from './examples/CanvasRootExample.vue'

const meta = preview.meta({
  title: 'Vue SDK/Canvas/Canvas Root',
  component: CanvasRootExample,
  parameters: {
    docs: {
      description: {
        component:
          'CanvasRoot connects the injected editor to the CanvasSurface inside it and renders the current page with CanvasKit.'
      }
    }
  }
})

export const Default = meta.story()

/** Draws without taking pointer input, as a thumbnail or a preview beside an editor does. */
export const DrawOnly = meta.story({
  render: () => ({
    components: { CanvasRootExample },
    template: '<CanvasRootExample :input="false" />'
  })
})
