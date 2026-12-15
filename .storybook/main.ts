import { defineMain } from '@storybook/vue3-vite/node'
import type { PluginOption } from 'vite'

import { ensureBrandAssets } from '@open-pencil/brand-tools'

function flattenPlugins(plugins: PluginOption[]): PluginOption[] {
  return plugins.flatMap((plugin) => (Array.isArray(plugin) ? flattenPlugins(plugin) : [plugin]))
}

await ensureBrandAssets(['web'])

export default defineMain({
  staticDirs: ['../public'],
  stories: ['../src/**/*.stories.@(js|ts)', '../packages/vue/src/**/*.stories.@(js|ts)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-themes'],
  // No component docs from either docgen: the server one runs out of memory on the editor's components.
  features: { docgenServer: false },
  framework: {
    name: '@storybook/vue3-vite',
    options: { docgen: false }
  },
  viteFinal(config) {
    // Storybook's template plugin aliases `vue` as a prefix, which sends `vue/server-renderer`,
    // what email previews render with, to the compiling build too; the alias below replaces it.
    const excludedPluginPrefixes = [
      'open-pencil-automation',
      'vite-plugin-pwa',
      'storybook:vue-template-compilation'
    ]

    config.plugins = flattenPlugins(config.plugins ?? []).filter((plugin) => {
      if (!plugin || typeof plugin !== 'object' || !('name' in plugin)) return true
      return !excludedPluginPrefixes.some((prefix) => plugin.name.startsWith(prefix))
    })
    const aliases = config.resolve?.alias ?? []
    config.resolve = {
      ...config.resolve,
      alias: [
        // Stories' templates compile in the browser, so `vue` itself is the compiling build.
        { find: /^vue$/, replacement: 'vue/dist/vue.esm-bundler.js' },
        ...(Array.isArray(aliases)
          ? aliases
          : Object.entries(aliases).map(([find, replacement]) => ({ find, replacement })))
      ]
    }
    return config
  },
  // Design System follows the families under src/components/ui; App follows product areas. Every
  // story sits under one of them (`@open-pencil/structure/story-titles`), which reads this list
  // without running the file, so it stays a literal here.
  storySorts: [
    {
      order: [
        'Design System',
        [
          'Actions',
          'Inputs',
          'Selection',
          'Feedback',
          'Overlays',
          'Layout',
          'Lists',
          'Navigation',
          'Paint'
        ],
        'App',
        [
          'Editor',
          ['Navigation', 'Layer Tree', 'Properties'],
          'Chat',
          ['Markdown', 'Message', 'Attachments'],
          'Collaboration',
          'Cloud',
          'Home',
          'Settings',
          'Shell',
          'Metrics',
          'Brand'
        ],
        'Vue SDK',
        '*'
      ]
    }
  ]
})
