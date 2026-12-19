import { compile } from 'tailwindcss'

export interface CompileTailwindCSSOptions {
  css?: string
  base?: string
  loadStylesheet?: (id: string, base: string) => Promise<string>
}

const DEFAULT_TAILWIND_CSS = '@import "tailwindcss";'

export async function compileTailwindCSS(
  classes: string | Iterable<string>,
  options: CompileTailwindCSSOptions = {}
): Promise<string> {
  const compiler = await compile(tailwindCompilerCSS(options.css), {
    base: options.base,
    loadStylesheet: async (id, base) => {
      const content = options.loadStylesheet
        ? await options.loadStylesheet(id, base)
        : await loadTailwindStylesheet(id)
      return { path: id, base, content }
    }
  })
  return compiler.build(normalizeClasses(classes))
}

function tailwindCompilerCSS(css: string | undefined): string {
  const trimmed = css?.trim()
  if (!trimmed) return DEFAULT_TAILWIND_CSS
  if (containsTailwindImport(trimmed)) return trimmed
  return `${DEFAULT_TAILWIND_CSS}\n${trimmed}`
}

function containsTailwindImport(css: string): boolean {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return /^\s*@import\s+(?:"tailwindcss(?:\/[^"]*)?"|'tailwindcss(?:\/[^']*)?')/m.test(
    withoutComments
  )
}

function normalizeClasses(classes: string | Iterable<string>): string[] {
  const classNames = typeof classes === 'string' ? [classes] : Array.from(classes)
  return classNames
    .flatMap((className) => className.split(/\s+/))
    .map((className) => className.trim())
    .filter((className) => className.length > 0)
}

/** Tailwind's stylesheets by the name CSS imports them by, each named in full for bundlers. */
const TAILWIND_STYLESHEETS: Partial<Record<string, () => string>> = {
  tailwindcss: () => import.meta.resolve('tailwindcss/index.css'),
  'tailwindcss/index.css': () => import.meta.resolve('tailwindcss/index.css'),
  'tailwindcss/preflight': () => import.meta.resolve('tailwindcss/preflight.css'),
  'tailwindcss/preflight.css': () => import.meta.resolve('tailwindcss/preflight.css'),
  'tailwindcss/theme': () => import.meta.resolve('tailwindcss/theme.css'),
  'tailwindcss/theme.css': () => import.meta.resolve('tailwindcss/theme.css'),
  'tailwindcss/utilities': () => import.meta.resolve('tailwindcss/utilities.css'),
  'tailwindcss/utilities.css': () => import.meta.resolve('tailwindcss/utilities.css')
}

async function loadTailwindStylesheet(id: string): Promise<string> {
  const url = new URL(TAILWIND_STYLESHEETS[id]?.() ?? import.meta.resolve(id))
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  return readFile(url, 'utf8')
}
