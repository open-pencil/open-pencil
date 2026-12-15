import { parse as parseRedirects } from 'cloudflare-redirect-parser'
import type { RedirectEntry } from 'cloudflare-redirect-parser'

/** Cloudflare Pages reads at most this many plain rules from `_redirects`. */
const STATIC_RULE_LIMIT = 2000

const isWildcard = (rule: RedirectEntry) => /[*:]/.test(rule.from)

function routeForPage(page: string): string {
  return `/${page.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`
}

/**
 * A rule for each English page a locale has no translation of, from the address the translation
 * would have to the English page. Old links and addresses a crawler already knows then reach the
 * page rather than a 404. The status is temporary, so a translation added later is not hidden by
 * a cached redirect.
 */
export function untranslatedPageRedirects(
  pages: readonly string[],
  localePrefixes: readonly string[]
): RedirectEntry[] {
  const known = new Set(pages)
  const english = pages
    .filter((page) => !localePrefixes.some((locale) => page.startsWith(`${locale}/`)))
    .filter((page) => page.endsWith('.md') && page !== 'index.md')
    .sort()
  return localePrefixes.flatMap((locale) =>
    english
      .filter((page) => !known.has(`${locale}/${page}`))
      .map((page) => {
        const route = routeForPage(page)
        return { from: `/${locale}${route.replace(/\/$/, '')}`, to: route, status: 302 }
      })
  )
}

/**
 * The site's `_redirects` with `rules` added ahead of its wildcard rules, which Cloudflare needs
 * last. A rule whose source the file already redirects is left out: the file's own rule wins.
 * Cloudflare matches a source exactly, so every plain rule, the file's own included, also gets a
 * twin for its address with a trailing slash.
 */
export function withRedirectRules(redirects: string, rules: readonly RedirectEntry[]): string {
  const existing = parseRedirects(redirects)
  const sources = new Set(existing.map((rule) => rule.from))
  const added: RedirectEntry[] = []
  const add = (rule: RedirectEntry) => {
    if (sources.has(rule.from)) return
    sources.add(rule.from)
    added.push(rule)
  }
  for (const rule of rules) add(rule)
  for (const rule of [...existing.filter((entry) => !isWildcard(entry)), ...added]) {
    add({ ...rule, from: `${rule.from.replace(/\/$/, '')}/` })
  }
  const plain = existing.filter((rule) => !isWildcard(rule)).length + added.length
  if (plain > STATIC_RULE_LIMIT) {
    throw new Error(
      `_redirects would hold ${plain} plain rules; Cloudflare Pages reads ${STATIC_RULE_LIMIT}.`
    )
  }
  const lines = redirects.split('\n')
  const wildcard = existing.find(isWildcard)?.from
  const found = lines.findIndex((line) => wildcard && line.trim().split(/\s+/, 1)[0] === wildcard)
  const at = found === -1 ? lines.length : found
  return [
    ...lines.slice(0, at),
    ...added.map((rule) => `${rule.from} ${rule.to} ${rule.status ?? 302}`),
    ...lines.slice(at)
  ].join('\n')
}

/** What `localeLink` reads of VitePress's page data and route. */
export interface LocaleLinkData {
  frontmatter: { value: Record<string, unknown> }
  localeIndex: { value: string }
}

export interface LocaleLinkRoute {
  data: { relativePath: string }
  hash: string
}

/**
 * Where the language menu sends a page: its translation, or that language's home when the page
 * has none (`translations` in its frontmatter, set by `applyPageSeo`). VitePress ships this
 * function to the browser as source, so it must not use anything outside its own body.
 */
export const localeLink = (
  data: LocaleLinkData,
  route: LocaleLinkRoute,
  targetLocale: string
): string => {
  const home = targetLocale === 'root' ? '/' : `/${targetLocale}/`
  const translations: unknown = data.frontmatter.value.translations
  if (!Array.isArray(translations) || !translations.includes(targetLocale)) return home
  const current = data.localeIndex.value
  const page = route.data.relativePath.slice(current === 'root' ? 0 : current.length + 1)
  return home + page.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '') + route.hash
}
