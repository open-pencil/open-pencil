import { defineConfig } from 'tsdown'

import { libraryConfig } from '@open-pencil/package-artifacts-tools/tsdown'

export default defineConfig(
  libraryConfig({
    // JSON that Node imports only with an attribute, and Vite bundles only without one.
    alwaysBundle: [/^mdn-data\//],
    entry: {
      index: './src/index.ts',
      browser: './src/browser.ts',
      'runtime/live': './src/runtime/live.ts',
      export: './src/export/index.ts',
      'scene-graph': './src/import/scene-graph.ts',
      'jsx-runtime': './src/import/jsx/runtime.ts',
      'jsx-dev-runtime': './src/import/jsx/dev-runtime.ts'
    }
  })
)
