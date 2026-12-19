import { join, resolve } from 'node:path'

import { embedDependencyFiles } from './embed-plugin'

export interface CompileCLIOptions {
  root: string
  outfile: string
  /** The platform to build for, as Bun names it (`bun-linux-x64-musl`); this machine's by default. */
  target?: string
}

/**
 * Compiles the CLI and every file it reads at run time into one program, from the packages' built
 * `dist`. ELK's worker is an entry of its own: named by its file alone, it lands where the
 * bundled `new URL('./worker.js', import.meta.url)` looks (`packages/core/src/layout/arrange/elk.ts`).
 */
export async function compileCLI({ root, outfile, target }: CompileCLIOptions): Promise<void> {
  const result = await Bun.build({
    entrypoints: [
      join(root, 'packages/cli/bin/compiled.js'),
      join(root, 'packages/core/dist/layout/arrange/worker.js')
    ],
    naming: { entry: '[name].[ext]' },
    target: 'bun',
    format: 'esm',
    bytecode: true,
    minify: true,
    plugins: [embedDependencyFiles()],
    compile: {
      outfile: resolve(outfile),
      trim: true,
      ...(target ? { target: target as Bun.Build.CompileTarget } : {})
    },
    throw: false
  })
  if (!result.success) throw new AggregateError(result.logs, 'The CLI did not compile')
}
