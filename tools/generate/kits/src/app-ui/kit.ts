import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools/workspace'

import type { KitDefinition, KitSources } from '../kit'

/**
 * The app's stories the kit draws its sets from, a page each in this order, by name, as files
 * under `src/components/ui`; each set is a story that declares `parameters.openpencil`.
 */
const STORIES: Record<string, string> = {
  button: 'button/AppButton.stories.ts',
  input: 'input/AppInput.stories.ts',
  alert: 'feedback/AppAlert.stories.ts',
  checkbox: 'toggle/AppCheckbox.stories.ts',
  switch: 'toggle/AppSwitch.stories.ts',
  tabs: 'tabs/AppTabs.stories.ts',
  collapsible: 'collapsible/AppCollapsible.stories.ts',
  select: 'select/AppSelect.stories.ts',
  dialog: 'dialog/Dialog.stories.ts'
}

async function appSources(): Promise<KitSources> {
  const root = await resolveWorkspaceRoot(fileURLToPath(import.meta.url))
  const src = join(root, 'src')
  const manifest: unknown = await Bun.file(join(root, 'package.json')).json()
  const version =
    typeof manifest === 'object' && manifest !== null && 'version' in manifest
      ? String(manifest.version)
      : 'unknown'
  return {
    root,
    stylesheet: join(src, 'app.css'),
    // The stories import the app's components themselves.
    modules: {},
    stories: Object.fromEntries(
      Object.entries(STORIES).map(([name, path]) => [name, join(src, 'components/ui', path)])
    ),
    // The worker takes the app's own aliases from its Vite source config.
    aliases: {},
    standIns: {},
    installer: `OpenPencil ${version}`,
    // Each story's meta describes its component, which its page shows.
    docs: {}
  }
}

/** The bundled Inter, which the interface is set in, relative to `src/app.css`. */
const INTER = '../packages/core/assets/InterVariable.ttf'

/** OpenPencil's own interface, its components drawn from the app's sources, in dark and light. */
export const APP_UI_KIT: KitDefinition = {
  name: 'OpenPencil UI',
  license: 'MIT',
  credits: [
    { name: 'Reka UI', author: 'Reka UI Contributors', url: 'https://reka-ui.com', license: 'MIT' },
    { name: 'Lucide', author: 'Lucide Contributors', url: 'https://lucide.dev', license: 'ISC' },
    { name: 'Inter', author: 'Rasmus Andersson', url: 'https://rsms.me/inter', license: 'OFL-1.1' }
  ],
  renderer: 'vue',

  page: join(dirname(fileURLToPath(import.meta.url)), 'Page.vue'),
  // The app's dark theme is its root's; light is the attribute the theme switch sets.
  modes: [{ name: 'Dark' }, { name: 'Light', rootAttributes: { 'data-theme': 'light' } }],
  sources: appSources,
  // The app draws its panels over its canvas color.
  pageBackground: 'color-canvas',
  // The app registers the bundled Inter under a name of its own at start; the page names Inter.
  css: `@font-face { font-family: Inter; src: url('${INTER}'); font-weight: 100 900; }
body { font-family: Inter, sans-serif; }`
}
