import { defineConfig } from 'tsdown'

import { libraryConfig } from '@open-pencil/package-artifacts-tools/tsdown'

export default defineConfig(
  libraryConfig({
    entry: {
      index: './src/index.ts',
      'commands/index': './src/commands/index.ts',
      'comark/index': './src/comark/index.ts'
    },
    // A Node program: chunks keep rolldown's hashed names, and nothing is shaken out.
    platform: 'node',
    treeshake: false,
    hash: true,
    chunks: 'default',
    // The MCP server and private Pixso adapter ship inside the CLI.
    alwaysBundle: ['@open-pencil/mcp', /^@open-pencil\/mcp\//, /^@open-pencil\/pixso(?:\/|$)/],
    neverBundle: ['@open-pencil/core', /^@open-pencil\/core\//, '@open-pencil/canvaskit']
  })
)
