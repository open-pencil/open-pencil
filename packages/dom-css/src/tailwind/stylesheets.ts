/**
 * Maps one of Tailwind's stylesheets (`theme.css`) to the `file:` URL it is read from: beside the
 * installed `tailwindcss` by default, or where a compiled program embeds its copy.
 */
export type TailwindStylesheetLocator = (file: string) => string

let locator: TailwindStylesheetLocator = (file) => import.meta.resolve(`tailwindcss/${file}`)

/** Points the compiler at the host's copy of Tailwind's stylesheets. Call before compiling. */
export function setTailwindStylesheetLocator(locate: TailwindStylesheetLocator): void {
  locator = locate
}

/** Reads one of Tailwind's stylesheets, such as `index.css`. */
export async function readTailwindStylesheet(file: string): Promise<string> {
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  return readFile(new URL(locator(file)), 'utf8')
}
