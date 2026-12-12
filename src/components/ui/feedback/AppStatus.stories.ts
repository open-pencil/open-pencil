import type { StatusTone } from '@/theme/feedback/status'

import preview from '#storybook/preview'

import AppStatus from './AppStatus.vue'

const tones: Record<StatusTone, string> = {
  neutral: 'Stopped',
  pending: 'Starting…',
  success: 'Running',
  warning: 'Unreachable',
  error: 'Error'
}

const meta = preview.meta({
  title: 'Design System/Feedback/Status',
  component: AppStatus,
  render: () => ({
    components: { AppStatus },
    setup: () => ({ tones: Object.entries(tones) }),
    template: `
      <div class="flex flex-col gap-3 bg-panel p-4">
        <AppStatus v-for="[tone, label] in tones" :key="tone" :tone="tone">{{ label }}</AppStatus>
      </div>`
  })
})

export const Tones = meta.story()
