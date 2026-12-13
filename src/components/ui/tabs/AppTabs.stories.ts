import { ref } from 'vue'
import IconImage from '~icons/lucide/image'
import IconSettings from '~icons/lucide/settings'

import preview from '#storybook/preview'

import AppTabsContent from './AppTabsContent.vue'
import AppTabsList from './AppTabsList.vue'
import AppTabsRoot from './AppTabsRoot.vue'
import AppTabsTrigger from './AppTabsTrigger.vue'

type Args = {
  orientation: 'horizontal' | 'vertical'
  activationMode: 'automatic' | 'manual'
  constrained: boolean
}
const meta = preview.type<{ args: Args }>().meta({
  title: 'Design System/Navigation/Tabs',
  args: { orientation: 'horizontal', activationMode: 'automatic', constrained: false },
  render: (args: Args) => ({
    components: {
      AppTabsRoot,
      AppTabsList,
      AppTabsTrigger,
      AppTabsContent,
      IconSettings,
      IconImage
    },
    setup: () => ({ selected: ref('general'), args }),
    template: `
      <AppTabsRoot v-model="selected" :orientation="args.orientation" :activation-mode="args.activationMode" class="h-64 max-w-xl bg-panel text-surface">
        <AppTabsList label="Settings">
          <AppTabsTrigger value="general">
            <template #leading><IconSettings class="size-3.5" /></template>
            {{ args.constrained ? '非常に長い一般設定のラベル' : 'General' }}
          </AppTabsTrigger>
          <AppTabsTrigger value="media">
            <template #leading><IconImage class="size-3.5" /></template>
            Media
            <template #trailing><span class="rounded bg-accent px-1 text-white">3</span></template>
          </AppTabsTrigger>
          <AppTabsTrigger value="unavailable" disabled>Unavailable</AppTabsTrigger>
        </AppTabsList>
        <AppTabsContent value="general" class="p-4">General preferences</AppTabsContent>
        <AppTabsContent value="media" class="p-4">Media preferences</AppTabsContent>
      </AppTabsRoot>
    `
  })
})
export const Default = meta.story({ name: 'Horizontal' })
export const Vertical = meta.story({ args: { orientation: 'vertical' } })
export const ConstrainedLabels = meta.story({
  args: { orientation: 'vertical', constrained: true }
})
export const ManualActivation = meta.story({ args: { activationMode: 'manual' } })
