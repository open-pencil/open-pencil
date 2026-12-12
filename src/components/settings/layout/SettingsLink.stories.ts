import preview from '#storybook/preview'

import SettingsLink from './SettingsLink.vue'

interface Args {
  href: string
  label: string
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/Layout/Link',
  component: SettingsLink,
  args: {
    href: 'https://openpencil.dev/programmable/mcp-server#webmcp',
    label: 'WebMCP setup guide'
  },
  render: (args) => ({
    components: { SettingsLink },
    setup: () => ({ args }),
    template: '<SettingsLink :href="args.href">{{ args.label }}</SettingsLink>'
  })
})

export const Documentation = meta.story()
export const APIKey = meta.story({
  args: { href: 'https://www.pexels.com/api/', label: 'Get API key' }
})
