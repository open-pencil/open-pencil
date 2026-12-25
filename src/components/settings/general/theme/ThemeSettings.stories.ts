import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import { BUNDLED_THEMES } from '@/app/shell/theme/bundled'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'

import preview from '#storybook/preview'

import ThemeEditor from './ThemeEditor.vue'
import ThemeSettings from './ThemeSettings.vue'

/** A theme a person made, which only themes of their own can be edited and deleted. */
const MINE: ThemeDefinition = {
  id: 'custom-sage',
  name: 'Sage',
  appearance: 'light',
  colors: { background: '#f1f5ef', accent: '#15803d' },
  tokens: { border: '#c9d6c3' }
}
const THEMES = [...BUNDLED_THEMES, MINE]
const editable = (theme: ThemeDefinition) => theme.id.startsWith('custom-')

type Args = { mode: 'auto' | 'light' | 'dark'; light: string; dark: string }

const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/Theme',
  args: { mode: 'auto', light: 'light', dark: 'dark' },
  render: (args) => ({
    components: { ThemeSettings, SettingsSection, SettingsGroup },
    setup: () => ({
      mode: ref(args.mode),
      light: ref(args.light),
      dark: ref(args.dark),
      themes: THEMES,
      editable
    }),
    template: `
      <div class="max-w-2xl bg-panel p-4">
        <SettingsSection>
          <template #title>Appearance</template>
          <SettingsGroup>
            <ThemeSettings v-model:mode="mode" v-model:light="light" v-model:dark="dark" :themes="themes" :editable="editable" />
          </SettingsGroup>
        </SettingsSection>
      </div>`
  })
})

/** Following the system: a theme for each appearance. */
export const FollowingSystem = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('radiogroup', { name: 'Light theme' })).toBeVisible()
    await expect(canvas.getByRole('radiogroup', { name: 'Dark theme' })).toBeVisible()
    await userEvent.click(canvas.getByRole('radio', { name: 'Midnight' }))
    await expect(canvas.getByRole('radio', { name: 'Midnight' })).toBeChecked()
    await expect(canvas.getByRole('radio', { name: 'Light' })).toBeChecked()
  }
})

/** Always light, with a theme of the person's own chosen, which has a menu. */
export const LightWithOwnTheme = meta.story({
  args: { mode: 'light', light: 'custom-sage' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('radiogroup', { name: 'Dark theme' })).toBeNull()
    // Every theme can be duplicated; only one's own can be edited too.
    await expect(canvas.getAllByRole('button', { name: 'Theme actions' })).toHaveLength(4)
    await userEvent.click(canvas.getAllByRole('button', { name: 'Theme actions' })[0])
    const menu = within(await within(document.body).findByRole('menu'))
    await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible()
    await expect(menu.queryByRole('menuitem', { name: 'Edit' })).toBeNull()
    await userEvent.keyboard('{Escape}')
    await expect(within(document.body).queryByRole('menu')).toBeNull()
  }
})

/** The editor on a theme of one's own, one color set exactly, beside its preview. */
export const Editor = meta.story({
  render: () => ({
    components: { ThemeEditor },
    setup: () => ({ open: ref(true), draft: ref<ThemeDefinition>({ ...MINE }) }),
    template: `<ThemeEditor v-model:open="open" v-model:theme="draft" heading="Edit theme" />`
  }),
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Edit theme' }))
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Sage')
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled()
  }
})

/** Text picked too faint to read is moved, and the editor says so. */
export const EditorMovesFaintText = meta.story({
  render: () => ({
    components: { ThemeEditor },
    setup: () => ({
      open: ref(true),
      draft: ref<ThemeDefinition>({
        id: 'custom-cocoa',
        name: 'Cocoa',
        appearance: 'dark',
        colors: { background: '#3b2f2a', text: '#6b5f58' },
        radius: 0
      })
    }),
    template: `<ThemeEditor v-model:open="open" v-model:theme="draft" heading="Edit theme" />`
  }),
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Edit theme' }))
    // The editor says it moved the text; the words are its own.
    await expect(dialog.getByRole('status')).toBeVisible()
  }
})
