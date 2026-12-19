import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import type { BunPlugin } from 'bun'

/**
 * Files dependencies read beside themselves, in the two forms they ask for them. A compiled
 * program has no package folder, and Bun embeds only what an import names, so each becomes a file
 * import. Core's own files need none of this (`@open-pencil/core/runtime-assets/embed`).
 */
const BESIDE_MODULE = /new URL\((["'])(?:\.\/)?([\w.-]+\.wasm)\1,\s*import\.meta\.url\)/g
const RESOLVED = /import\.meta\.resolve\((["'])(tailwindcss\/[\w.-]+\.css)\1\)/g
const REQUIRED_JSON = /\brequire\((["'])([^"']+\.json)\1\)/g

const LOADERS = /[\\/](?:taffy[\\/]dist[\\/]taffy|harfbuzzjs[\\/]dist[\\/]harfbuzz)\.js$/
const TAILWIND_READERS = /[\\/]dom-css[\\/](?:dist|src)[\\/].*\.[jt]s$/
const CSS_TREE = /[\\/]css-tree[\\/]lib[\\/](?:data|data-patch|version)\.js$/

/** Rewrites each lookup to an import's name, and puts the imports ahead of the module. */
function importing(
  source: string,
  lookup: RegExp,
  attributes: string,
  use: (name: string) => string,
  specifier: (path: string) => string = (path) => path
): string {
  const imports: string[] = []
  const code = source.replace(lookup, (_match, _quote, path: string) => {
    const name = `__embedded${imports.length}`
    imports.push(`import ${name} from ${JSON.stringify(specifier(path))}${attributes};`)
    return use(name)
  })
  return `${imports.join('\n')}\n${code}`
}

/** Embeds the WebAssembly, JSON, and CSS files dependencies read beside themselves. */
export function embedDependencyFiles(): BunPlugin {
  const asFile = ` with { type: 'file' }`
  return {
    name: 'open-pencil:embed-dependency-files',
    setup(build) {
      // A workspace's packages resolve to their sources, which import text as Vite's `?raw`.
      build.onResolve({ filter: /\?raw$/ }, ({ path, importer }) => ({
        path: resolve(dirname(importer), path.slice(0, -'?raw'.length)),
        namespace: 'raw'
      }))
      build.onLoad({ filter: /.*/, namespace: 'raw' }, async ({ path }) => ({
        contents: await readFile(path, 'utf8'),
        loader: 'text'
      }))
      build.onLoad({ filter: LOADERS }, async ({ path }) => {
        const contents = importing(
          await readFile(path, 'utf8'),
          BESIDE_MODULE,
          asFile,
          (name) => `Bun.pathToFileURL(${name})`,
          (file) => `./${file}`
        )
        if (!contents.includes('__embedded0'))
          throw new Error(`${path} no longer reads its .wasm as expected`)
        return { contents, loader: 'js' }
      })
      build.onLoad({ filter: TAILWIND_READERS }, async ({ path }) => ({
        contents: importing(
          await readFile(path, 'utf8'),
          RESOLVED,
          asFile,
          (name) => `Bun.pathToFileURL(${name}).href`
        ),
        loader: path.endsWith('.ts') ? 'ts' : 'js'
      }))
      build.onLoad({ filter: CSS_TREE }, async ({ path }) => {
        const contents = importing(await readFile(path, 'utf8'), REQUIRED_JSON, '', (name) => name)
        if (!contents.includes('__embedded0'))
          throw new Error(`${path} no longer reads its JSON as expected`)
        return { contents, loader: 'js' }
      })
    }
  }
}
