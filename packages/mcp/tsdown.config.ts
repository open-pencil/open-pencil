import { fileURLToPath } from 'node:url'

import { defineConfig } from 'tsdown'

import { libraryConfig } from '@open-pencil/package-artifacts-tools/tsdown'
import { bundledNotices } from '@open-pencil/release-packages-tools/notices/tsdown'

/** Packages that load a WebAssembly file beside their own module. */
const WASM_PACKAGES = ['@open-pencil/canvaskit', '@open-pencil/taffy', 'harfbuzzjs']

// Node programs: chunks keep rolldown's hashed names, and nothing is shaken out.
const program = { platform: 'node', treeshake: false, hash: true, chunks: 'default' } as const

export default defineConfig([
  libraryConfig({
    ...program,
    entry: {
      server: './src/server.ts',
      transport: './src/transport/paths.ts',
      discovery: './src/transport/discovery.ts',
      tools: './src/tool/index.ts'
    }
  }),
  // The commands bundle their dependencies: Node otherwise opens over 2,000 module files before
  // the server listens, which on Windows can outlast the time the desktop app waits for it.
  libraryConfig({
    ...program,
    entry: { index: './src/index.ts', stdio: './src/stdio.ts' },
    outDir: './dist/bin',
    // Maps of every dependency would triple the package.
    sourcemap: false,
    alwaysBundle: [/./],
    neverBundle: WASM_PACKAGES,
    plugins: [bundledNotices(fileURLToPath(new URL('../..', import.meta.url)))],
    // css-tree's own entry reads its data files beside itself; its bundled build holds them.
    alias: { 'css-tree': 'css-tree/dist/csstree.esm' }
  })
])
