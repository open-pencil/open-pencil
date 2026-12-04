import { pascalCase } from 'es-toolkit/string'

/**
 * Claim `base`, or the first free `base<separator><n>` from 2 on. `key` decides which
 * names collide, e.g. ignoring case for file names on case-insensitive file systems.
 */
export function claimName(
  base: string,
  taken: Set<string>,
  { separator = '', key = (name: string) => name } = {}
): string {
  let name = base
  for (let n = 2; taken.has(key(name)); n++) name = `${base}${separator}${n}`
  taken.add(key(name))
  return name
}

const NOT_IDENTIFIER_PART = /[^\p{ID_Continue}]/gu
const IDENTIFIER_START = /^\p{ID_Start}/u

/**
 * A lone letter from Unicode's mathematical letters, such as the `𝐓` design kits put before a
 * text property's name: a marker set in a letter's style, not part of the name. The block's
 * digits, from U+1D7CE, are not markers: NFKC writes them plain.
 */
const STYLED_LETTER_MARKER = /(?<=^|\s)[\u{1D400}-\u{1D7CB}](?=\s|$)/gu

/**
 * A PascalCase JavaScript identifier for `text`, prefixed with `fallback` when it cannot start one.
 * Letters in a style, such as `𝐁𝐨𝐥𝐝`, are written plain.
 */
export function identifierName(text: string, fallback: string): string {
  const plain = text.replace(STYLED_LETTER_MARKER, ' ').normalize('NFKC')
  const name = pascalCase(plain).replace(NOT_IDENTIFIER_PART, '')
  return IDENTIFIER_START.test(name) ? name : `${fallback}${name}`
}

/**
 * Storybook's `sanitize` from `src/csf/csf-utils.ts`, which turns titles into story ids.
 * It is only exported from `storybook/internal/csf`, so it is copied here; a test keeps
 * the copy equal to the installed Storybook.
 */
export function storyId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[ ’–—―′¿'`~!@#$%^&*()_|+\-=?;:'",.<>{}[\]\\/]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
}

/**
 * Tags a story file carries, which Storybook's sidebar filter and `main.ts` `tags` options
 * select by: every exported file, and the page it comes from.
 */
export const fileTags = (page: string) => ['openpencil', `page:${storyId(page)}`]

/**
 * The tag every story but a file's first carries: each other variant or state. Excluding it
 * in Storybook leaves one story per component, the one the design shows at rest.
 */
export const VARIANT_TAG = 'variant'
