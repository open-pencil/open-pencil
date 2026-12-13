import preview from '#storybook/preview'

import type { AlertProps } from './alert'
import AppAlert from './AppAlert.vue'

const meta = preview.type<{ args: AlertProps }>().meta({
  title: 'Design System/Feedback/Alert',
  component: AppAlert,
  args: {
    heading: 'Connection information',
    description: 'This message stays visible while it is relevant.',
    tone: 'info'
  },
  render: (args) => ({
    components: { AppAlert },
    setup: () => ({ args }),
    template: '<div class="w-96 max-w-full"><AppAlert v-bind="args" /></div>'
  })
})
export const Info = meta.story()
export const Success = meta.story({ args: { tone: 'success', heading: 'Connection verified' } })
export const Warning = meta.story({
  args: {
    tone: 'warning',
    heading: 'Some changes are already saved',
    description: 'Review the settings and retry the remaining changes.'
  }
})
export const Error = meta.story({
  args: {
    tone: 'error',
    heading: 'Could not save changes',
    description: 'Check the settings and try again.'
  }
})
