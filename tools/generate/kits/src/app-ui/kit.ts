import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools/workspace'

import type { KitDefinition, KitSources } from '../kit'

/** The app's own components the page draws, by module name, as files under `src`. */
const MODULES: Record<string, string> = {
  button: 'components/ui/button/AppButton.vue',
  input: 'components/ui/input/AppInput.vue',
  alert: 'components/ui/feedback/AppAlert.vue',
  checkbox: 'components/ui/toggle/AppCheckbox.vue',
  switch: 'components/ui/toggle/AppSwitch.vue',
  'tabs-root': 'components/ui/tabs/AppTabsRoot.vue',
  'tabs-list': 'components/ui/tabs/AppTabsList.vue',
  'tabs-trigger': 'components/ui/tabs/AppTabsTrigger.vue',
  'tabs-content': 'components/ui/tabs/AppTabsContent.vue',
  collapsible: 'components/ui/collapsible/AppCollapsible.vue',
  select: 'components/ui/select/AppSelect.vue',
  dialog: 'components/ui/dialog/AppDialog.vue'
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
    modules: Object.fromEntries(
      Object.entries(MODULES).map(([name, path]) => [name, join(src, path)])
    ),
    // The worker takes the app's own aliases from its Vite source config.
    aliases: {},
    standIns: {},
    installer: `OpenPencil ${version}`,
    // The page describes each component itself (`sets.ts`).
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
