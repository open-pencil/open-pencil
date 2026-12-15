import { defineConfig } from 'tsdown'

import { libraryConfig } from '@open-pencil/package-artifacts-tools/tsdown'

export default defineConfig(
  libraryConfig({
    entry: {
      index: './src/index.ts',
      styles: './src/styles/index.ts'
    },
    // Each module in a file of its own, so the styles entry, which browsers load, never shares a
    // chunk with the runtime, which parses with CSSOM (`packages/dom-css/AGENTS.md`).
    chunks: 'unbundle'
  })
)
