import { expect, userEvent, within } from 'storybook/test'

import {
  appPreferences,
  updateSharingPreferences,
  type UsageStatsConsent
} from '@/app/settings/preferences/store'
import { usageStatsPrompt } from '@/app/telemetry'

import preview from '#storybook/preview'

import UsageStatsPrompt from './UsageStatsPrompt.vue'
import UsageStatsQuestion from './UsageStatsQuestion.vue'

interface Args {
  consent: UsageStatsConsent
  source: 'welcome' | 'prompt'
}

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/Sharing/Usage Stats Question',
  component: UsageStatsQuestion,
  args: { consent: 'unset', source: 'welcome' },
  render: (args) => ({
    components: { UsageStatsQuestion },
    setup() {
      updateSharingPreferences({ usageStats: args.consent })
      return { args }
    },
    template: '<div class="max-w-80"><UsageStatsQuestion :source="args.source" /></div>'
  })
})

export const Asking = meta.story()

export const Accepted = meta.story({ args: { consent: 'granted' } })

export const Declined = meta.story({ args: { consent: 'denied' } })

/** Answering replaces the choices with the answer and where to change it. */
export const Answering = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Share stats' }))
    await expect(canvas.getByRole('status')).toHaveTextContent('Thank you.')
    await expect(appPreferences.value.sharing.usageStats).toBe('granted')
  }
})

/** The card shown once the first-run welcome closes, and on a later launch until answered. */
export const Prompt = meta.story({
  render: () => ({
    components: { UsageStatsPrompt },
    setup() {
      updateSharingPreferences({ usageStats: 'unset' })
      usageStatsPrompt.value = 'welcome'
      return {}
    },
    template: '<UsageStatsPrompt />'
  })
})
