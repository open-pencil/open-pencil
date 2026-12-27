import { ref } from 'vue'
import IconImage from '~icons/lucide/image'
import IconSettings from '~icons/lucide/settings'

import preview from '#storybook/preview'
import { useArgModel } from '#storybook/stories'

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
  parameters: {
    docs: {
      description: {
        component: 'Panels chosen by their tabs, and a tab on its own, chosen or not.'
      }
    }
  },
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

/** Whether a drawn tab is chosen, and its interaction state's `disabled`. */
type TabArgs = { selected: boolean; disabled: boolean }

/**
 * A tab on its own, chosen and not, as OpenPencil's own UI kit draws it: tabs of its own that draw
 * no box hold it, and it is a `Tabs.Tab`, a trigger with a chosen look of its own
 * (`parameters.openpencil`).
 */
export const Tab = meta.type<{ args: TabArgs }>().story({
  args: { selected: true, disabled: false },
  parameters: {
    openpencil: {
      set: 'Tab',
      variants: { selected: 'Selected' },
      states: true,
      behaviour: {
        values: { value: { property: 'Selected', on: 'On', off: 'Off' } },
        states: 'State'
      },
      element: 'Tabs.Tab',
      root: '[role=tab]',
      cell: { width: 112, height: 40 }
    }
  },
  render: (args: TabArgs) => ({
    components: { AppTabsRoot, AppTabsList, AppTabsTrigger },
    setup: () => ({
      args,
      selected: useArgModel(() => (args.selected ? 'design' : 'other'))
    }),
    template: `
      <AppTabsRoot v-model="selected" class="contents">
        <AppTabsList label="Mode" class="contents">
          <AppTabsTrigger value="design" :disabled="args.disabled">Design</AppTabsTrigger>
        </AppTabsList>
      </AppTabsRoot>
    `
  })
})

/**
 * Tabs with their panels, as OpenPencil's own UI kit draws them, each trigger an instance of the
 * Tab set, chosen as its tabs choose it (`parameters.openpencil`).
 */
export const Tabs = meta.story({
  parameters: {
    openpencil: {
      set: 'Tabs',
      reka: 'Tabs',
      behaviour: {},
      instances: [
        {
          selector: '[role=tab]',
          of: 'Tab',
          variant: {
            Selected: { attribute: 'data-state', values: { active: 'On', inactive: 'Off' } },
            State: 'Default'
          }
        }
      ],
      cell: { width: 360, height: 120 }
    }
  },
  render: () => ({
    components: { AppTabsRoot, AppTabsList, AppTabsTrigger, AppTabsContent },
    setup: () => ({ selected: ref('design') }),
    template: `
      <AppTabsRoot v-model="selected" class="w-80">
        <AppTabsList label="Mode">
          <AppTabsTrigger value="design">Design</AppTabsTrigger>
          <AppTabsTrigger value="prototype">Prototype</AppTabsTrigger>
          <AppTabsTrigger value="code">Code</AppTabsTrigger>
        </AppTabsList>
        <AppTabsContent value="design" class="p-3 text-xs text-muted">Design settings</AppTabsContent>
        <AppTabsContent value="prototype" class="p-3 text-xs text-muted">Prototype settings</AppTabsContent>
        <AppTabsContent value="code" class="p-3 text-xs text-muted">Code settings</AppTabsContent>
      </AppTabsRoot>
    `
  })
})
