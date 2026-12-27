import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import type { BunPlugin } from 'bun'

export interface CompileOptions {
  root: string
  outfile: string
  /** The platform to build for, as Bun names it (`bun-linux-x64-musl`); this machine's by default. */
  target?: string
}

const RAW_TEXT = 'raw-text'

/** Text imported as `?raw`, as workspace packages' sources, which Bun resolves to, import it. */
const rawText: BunPlugin = {
  name: 'open-pencil:raw-text',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, ({ path, importer }) => ({
      path: resolve(dirname(importer), path.slice(0, -'?raw'.length)),
      namespace: RAW_TEXT
    }))
    build.onLoad({ filter: /.*/, namespace: RAW_TEXT }, async ({ path }) => ({
      contents: await readFile(path, 'utf8'),
      loader: 'text'
    }))
  }
}

/** css-tree's self-contained build, since its modules `require` JSON Bun cannot follow. */
const selfContainedCSSTree: BunPlugin = {
  name: 'open-pencil:css-tree',
  setup(build) {
    build.onResolve({ filter: /^css-tree$/ }, ({ importer }) => ({
      path: Bun.resolveSync('css-tree/dist/csstree.esm', dirname(importer))
    }))
  }
}

/** The WebAssembly Taffy and HarfBuzz read beside their modules. */
function engineFiles(root: string): string[] {
  const core = join(root, 'packages/core')
  const beside = (specifier: string, file: string) =>
    join(dirname(Bun.resolveSync(specifier, core)), file)
  return [beside('@open-pencil/taffy', 'taffy.wasm'), beside('harfbuzzjs', 'harfbuzz.wasm')]
}

/**
 * Compiles `entrypoints` into one program, the first of them its main module. The other
 * files, and the engines' WebAssembly, are embedded under their own names beside it, where
 * `new URL('./<file>', import.meta.url)` looks once modules are bundled. Returns every file the
 * program bundles or embeds, whose licenses it carries.
 */
export async function compileProgram(
  entrypoints: string[],
  { root, outfile, target }: CompileOptions
): Promise<string[]> {
  const result = await Bun.build({
    entrypoints: [...entrypoints, ...engineFiles(root)],
    naming: { entry: '[name].[ext]', asset: '[name].[ext]' },
    loader: { '.wasm': 'file', '.css': 'file', '.ttf': 'file', '.woff2': 'file' },
    target: 'bun',
    format: 'esm',
    bytecode: true,
    minify: true,
    plugins: [rawText, selfContainedCSSTree],
    metafile: true,
    compile: {
      outfile: resolve(outfile),
      trim: true,
      ...(target ? { target: target as Bun.Build.CompileTarget } : {})
    },
    throw: false
  })
  if (!result.success) throw new AggregateError(result.logs, 'The program did not compile')
  if (!result.metafile) throw new Error('The build reported no metafile')
  // The metafile names a file a plugin loads by its namespace and path.
  return Object.keys(result.metafile.inputs).map((input) =>
    resolve(input.startsWith(`${RAW_TEXT}:`) ? input.slice(RAW_TEXT.length + 1) : input)
  )
}

/** The files in `folder` matching `pattern`, as absolute paths in a stable order. */
function filesIn(folder: string, pattern: string): string[] {
  return [...new Bun.Glob(pattern).scanSync({ cwd: folder, absolute: true })].sort()
}

/** The files Core reads at run time, which `@open-pencil/core/runtime-assets/embed` finds by name. */
function runtimeFiles(root: string): string[] {
  const core = join(root, 'packages/core')
  const tailwind = dirname(Bun.resolveSync('tailwindcss/index.css', join(root, 'packages/dom-css')))
  return [
    Bun.resolveSync('@open-pencil/canvaskit/dist/canvaskit.wasm', core),
    Bun.resolveSync('@open-pencil/html-engine/wasm/html-engine.wasm', core),
    ...filesIn(join(core, 'assets'), '*.{ttf,woff2}'),
    ...filesIn(tailwind, '*.css')
  ]
}

/** Compiles the CLI, from the packages' built `dist`, with ELK's layout worker. */
export async function compileCLI(options: CompileOptions): Promise<string[]> {
  const { root } = options
  return compileProgram(
    [
      join(root, 'packages/cli/bin/compiled.js'),
      join(root, 'packages/core/dist/layout/arrange/worker.js'),
      ...runtimeFiles(root)
    ],
    options
  )
}
