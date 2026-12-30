import { defineConfig } from 'tsdown'

import { libraryConfig } from '@open-pencil/package-artifacts-tools/tsdown'

export default defineConfig(
  libraryConfig({
    entry: {
      index: './src/index.ts',
      schema: './src/schema.ts',
      'frame/index': './src/frame/index.ts',
      'frame/vue': './src/frame/vue.ts',
      'frame/react': './src/frame/react.ts',
      'host/vue': './src/host/vue.ts',
      'host/react': './src/host/react.ts',
      'host/start': './src/host/start.ts',
      'vite/index': './src/vite/index.ts'
    }
  })
)
