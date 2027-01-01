import { expect, userEvent, waitFor, within } from 'storybook/test'
import { ref } from 'vue'

import { BUNDLED_THEMES } from '@/app/shell/theme/bundled'
import type { ThemeDefinition } from '@/app/shell/theme/define'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import preview from '#storybook/preview'

import ThemeEditor from './ThemeEditor.vue'
import ThemeSettings from './ThemeSettings.vue'

/** A theme a person made, which only themes of their own can be deleted. */
const MINE: ThemeDefinition = {
  id: 'custom-sage',
  name: 'Sage',
  appearance: 'light',
  colors: { background: '#f1f5ef', accent: '#15803d' },
  tokens: { border: '#c9d6c3' },
  components: { button: { defaultVariants: { shape: 'pill' } } }
}
const THEMES = [...BUNDLED_THEMES, MINE]

/** The editor open on `theme`; `deletable` as for a theme of one's own. */
function editorOn(theme: ThemeDefinition, deletable = false) {
  return () => ({
    components: { ThemeEditor },
    setup: () => ({ open: ref(true), draft: ref<ThemeDefinition>({ ...theme }), deletable }),
    template: `<ThemeEditor v-model:open="open" v-model:theme="draft" heading="Edit theme" :deletable="deletable" />`
  })
}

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
      own: new Set([MINE.id])
    }),
    template: `
      <div class="max-w-2xl bg-panel p-4">
        <SettingsSection>
          <template #title>Appearance</template>
          <SettingsGroup>
            <ThemeSettings
              v-model:mode="mode"
              v-model:light="light"
              v-model:dark="dark"
              :themes="themes"
              :own="own"
              appearance="dark"
            />
          </SettingsGroup>
        </SettingsSection>
      </div>`
  })
})

/** Following the system: a theme for each appearance, and the one in effect at work. */
export const FollowingSystem = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('combobox', { name: 'Light theme' })).toBeVisible()
    await expect(canvas.getByRole('combobox', { name: 'Dark theme' })).toHaveTextContent('Dark')
    await expect(canvas.getByText('Preview: Dark')).toBeVisible()
  }
})

/** Choosing a theme for the other appearance shows it at work, own themes in their own group. */
export const ChoosingPreviews = meta.story({
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('combobox', { name: 'Light theme' }))
    const list = within(await within(document.body).findByRole('listbox'))
    await expect(list.getByText('Your themes')).toBeVisible()
    await userEvent.click(list.getByRole('option', { name: 'Sage' }))
    await waitFor(() => expect(canvas.getByText('Preview: Sage')).toBeVisible())
    await expect(canvas.getByRole('combobox', { name: 'Light theme' })).toHaveTextContent('Sage')
  }
})

/** Always light: only the light theme can be chosen. */
export const AlwaysLight = meta.story({
  args: { mode: 'light' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('combobox', { name: 'Dark theme' })).toBeNull()
    await expect(canvas.getByRole('combobox', { name: 'Light theme' })).toBeVisible()
  }
})

/** The editor on a theme of one's own: its colors at work in a window, and Delete. */
export const Editor = meta.story({
  render: editorOn(MINE, true),
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Edit theme' }))
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Sage')
    await expect(dialog.getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled()
  }
})

/** Restyling a component: a slot's classes reach its specimen at once, and mark it changed. */
export const EditorComponents = meta.story({
  render: editorOn(MINE),
  play: async () => {
    const body = within(document.body)
    const dialog = within(await body.findByRole('dialog', { name: 'Edit theme' }))
    await userEvent.click(dialog.getByRole('tab', { name: 'Components' }))
    await userEvent.click(dialog.getByRole('option', { name: /^button/ }))
    // Pasted: typed, its brackets would read as key names.
    await userEvent.click(dialog.getByRole('textbox', { name: 'base' }))
    await userEvent.paste('tracking-[0.125rem]')
    const specimen = document.querySelector<HTMLElement>('[data-test-id="theme-specimen"]')
    const button = specimen?.querySelector<HTMLElement>('button')
    if (!button) throw new Error('No button specimen')
    await waitFor(() => expect(getComputedStyle(button).letterSpacing).toBe('2px'))
    await expect(dialog.getByRole('option', { name: /Changed by this theme/ })).toBeVisible()
    // A default variant goes back to the component's own through the first option.
    await userEvent.click(dialog.getByRole('combobox', { name: 'shape' }))
    await userEvent.click(
      within(document.body).getByRole('option', { name: 'As designed (rounded)' })
    )
    await expect(dialog.getByRole('combobox', { name: 'shape' })).toHaveTextContent(
      'As designed (rounded)'
    )
  }
})

/** Every component a theme can restyle has a specimen, drawn in the theme being edited. */
export const EditorEverySpecimen = meta.story({
  render: editorOn(MINE),
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Edit theme' }))
    await userEvent.click(dialog.getByRole('tab', { name: 'Components' }))
    for (const name of Object.keys(THEMED_COMPONENTS)) {
      await userEvent.click(dialog.getByRole('option', { name: new RegExp(`^${name}( |$)`) }))
      await expect(dialog.getByRole('heading', { name, level: 3 })).toBeVisible()
      const specimen = document.querySelector('[data-test-id="theme-specimen"]')
      await expect(specimen?.querySelector('section')).not.toBeNull()
    }
  }
})

/** Text picked too faint to read is moved, and the editor says so. */
export const EditorMovesFaintText = meta.story({
  render: editorOn({
    id: 'custom-cocoa',
    name: 'Cocoa',
    appearance: 'dark',
    colors: { background: '#3b2f2a', text: '#6b5f58' },
    radius: 0
  }),
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog', { name: 'Edit theme' }))
    // The editor says it moved the text; the words are its own.
    await expect(dialog.getByRole('status')).toBeVisible()
  }
})
