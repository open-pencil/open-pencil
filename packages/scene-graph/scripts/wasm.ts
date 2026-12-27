// Builds the scene graph crate's WebAssembly module into wasm/, unless it is current with its
// sources and the fig crate's, which it reads documents with. Only the fig package's crate tests
// load it, to compare variables with the TypeScript reader.
//   bun scripts/wasm.ts [--check]
import { join } from 'node:path'

import { buildWasmModule } from '@open-pencil/package-artifacts-tools/wasm'

await buildWasmModule(
  {
    packageDir: join(import.meta.dir, '..'),
    library: 'open_pencil_scene_graph',
    output: 'scene-graph.wasm',
    // The raw functions the tests call, which a crate depending on this one leaves out.
    features: ['exports'],
    dependencies: ['packages/fig']
  },
  { check: process.argv.includes('--check') }
)
