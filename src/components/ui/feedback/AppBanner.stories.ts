import preview from '#storybook/preview'

import AppBanner from './AppBanner.vue'

const meta = preview.meta({
  title: 'Design System/Feedback/Banner',
  component: AppBanner,
  parameters: { layout: 'fullscreen' }
})

export const Dismissible = meta.story({
  render: () => ({
    components: { AppBanner },
    template: `
      <AppBanner storage-key="storybook-banner-dismissed">
        This display or browser cannot show Display-P3 colors, so the canvas previews them in sRGB.
        <template #dismiss>Dismiss</template>
      </AppBanner>
    `
  })
})

export const WithAction = meta.story({
  render: () => ({
    components: { AppBanner },
    template: `
      <AppBanner>
        A community example, open read-only.
        <template #action>Save a copy</template>
      </AppBanner>
    `
  })
})

export const Persistent = meta.story({
  render: () => ({
    components: { AppBanner },
    template: `<AppBanner>This banner cannot be dismissed.</AppBanner>`
  })
})
