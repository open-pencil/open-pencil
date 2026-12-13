import { alertTheme } from '@open-pencil/theme'

import preview from '#storybook/preview'

import type { AlertProps } from './alert'
import AppAlert from './AppAlert.vue'

const meta = preview.type<{ args: AlertProps }>().meta({
  title: 'Design System/Feedback/Alert',
  component: AppAlert,
  parameters: {
    docs: {
      description: { component: 'What just happened, or what went wrong, in one of four tones.' }
    }
  },
  argTypes: { tone: { control: 'select', options: Object.keys(alertTheme.variants.tone) } },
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

/** An alert in each tone, as OpenPencil's own UI kit draws it (`parameters.openpencil`). */
export const Variants = meta.story({
  args: {
    heading: 'Fonts are missing',
    description: 'Two families fall back to Inter until they load.'
  },
  parameters: { openpencil: { variants: { tone: 'Tone' }, cell: { width: 360, height: 96 } } },
  render: (args) => ({
    components: { AppAlert },
    setup: () => ({ args }),
    template: '<AppAlert v-bind="args" class="w-80" />'
  })
})
