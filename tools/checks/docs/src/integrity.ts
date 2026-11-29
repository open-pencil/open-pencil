import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path'

import { parse as parseCloudflareRedirects } from 'cloudflare-redirect-parser'
import { franc } from 'franc'
import type { Definition, Link, Root } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { visit } from 'unist-util-visit'

export interface DocsIntegrityOptions {
  docsRoot: string
  localePrefixes: readonly string[]
  redirectsPath: string
  sidebarLinks: readonly string[]
}

export interface DocsIntegrityResult {
  canonicalPageCount: number
  errors: string[]
  localeMissingPages: Record<string, string[]>
  localePlaceholderPages: Record<string, string[]>
  localeSuspectPages: Record<string, string[]>
  markdownFiles: string[]
}

const EXTERNAL_SCHEMES = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i
const MEDIA_EXTENSIONS = new Set([
  '.avif',
  '.fig',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.json',
  '.pen',
  '.png',
  '.svg',
  '.txt',
  '.webp'
])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const LOCALE_LANGUAGE_CODES: Record<string, string> = {
  de: 'deu',
  es: 'spa',
  fr: 'fra',
  it: 'ita',
  pl: 'pol',
  ru: 'rus'
}

function walkMarkdown(directory: string): string[] {
  if (!existsSync(directory)) return []

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.name === 'node_modules' || entry.name === '.vitepress') return []
    if (entry.isDirectory()) return walkMarkdown(path)
    return entry.isFile() && entry.name.endsWith('.md') ? [path] : []
  })
}

function routeCandidates(docsRoot: string, route: string): string[] {
  const routePath = route.replace(/^\//, '').replace(/\/$/, '')
  const base = resolve(docsRoot, routePath)
  if (extname(base)) return [base]
  return [base, `${base}.md`, join(base, 'index.md')]
}

function fileCandidates(path: string): string[] {
  if (extname(path)) return [path]
  return [path, `${path}.md`, join(path, 'index.md')]
}

function routeExists(docsRoot: string, route: string): boolean {
  return routeCandidates(docsRoot, route).some(existsSync)
}

function markdownLinks(source: string): Array<Link | Definition> {
  const links: Array<Link | Definition> = []
  const tree = fromMarkdown(source) as Root
  visit(tree, 'link', (node) => links.push(node))
  visit(tree, 'definition', (node) => links.push(node))
  return links
}

function validateMarkdownLinks(docsRoot: string, markdownFiles: string[]): string[] {
  const errors: string[] = []

  for (const file of markdownFiles) {
    for (const link of markdownLinks(readFileSync(file, 'utf8'))) {
      const target = link.url.split(/[?#]/, 1)[0]?.trim() ?? ''
      if (!target || target.startsWith('#') || EXTERNAL_SCHEMES.test(target)) continue

      const path = target.startsWith('/')
        ? resolve(docsRoot, target.replace(/^\//, ''))
        : resolve(dirname(file), target)
      if (MEDIA_EXTENSIONS.has(extname(path)) || fileCandidates(path).some(existsSync)) continue

      errors.push(`${relative(docsRoot, file)} links to missing target '${target}'.`)
    }
  }

  return errors
}

/** What a redirect from `from` would hide here: a page, or a section's pages for `/section/*`. */
function shadowedBy(docsRoot: string, from: string): string | null {
  const section = from.endsWith('/*') ? from.slice(0, -'*'.length) : null
  if (section) {
    return existsSync(join(docsRoot, section))
      ? `Redirect source '${from}' still has pages and would shadow them.`
      : null
  }
  return routeExists(docsRoot, from)
    ? `Redirect source '${from}' still has a page and would shadow it.`
    : null
}

/**
 * Cloudflare counts every rule after the first wildcard as dynamic and reads at most 100 of those,
 * so plain rules placed after one are silently dropped once the count runs out.
 */
function validateRedirectOrder(redirects: { from: string }[]): string[] {
  const wildcard = redirects.find((redirect) => /[*:]/.test(redirect.from))?.from
  if (!wildcard) return []
  return redirects
    .slice(redirects.findIndex((redirect) => redirect.from === wildcard))
    .filter((redirect) => !/[*:]/.test(redirect.from))
    .map(
      (redirect) =>
        `Redirect '${redirect.from}' follows the wildcard rule '${wildcard}'; put wildcard rules last.`
    )
}

function validateRedirects(docsRoot: string, redirectsPath: string): string[] {
  if (!existsSync(redirectsPath)) return [`Missing redirects file '${redirectsPath}'.`]

  const source = readFileSync(redirectsPath, 'utf8')
  const redirects = parseCloudflareRedirects(source)
  const errors = validateRedirectOrder(redirects)
  const seenSources = new Set<string>()
  for (const redirect of redirects) {
    const status = redirect.status ?? 302
    if (seenSources.has(redirect.from)) {
      errors.push(`Redirect '${redirect.from}' is duplicated.`)
    }
    seenSources.add(redirect.from)

    if (!REDIRECT_STATUSES.has(status)) {
      errors.push(`Redirect '${redirect.from}' has unsupported status '${status}'.`)
    }
    // A page that moved to another site, such as Cloud's pricing to its billing service, goes
    // there by its HTTPS address; there is no page here to check it against.
    const elsewhere = URL.canParse(redirect.to) && new URL(redirect.to).protocol === 'https:'
    if (!redirect.from.startsWith('/') || (!redirect.to.startsWith('/') && !elsewhere)) {
      errors.push(`Redirect '${redirect.from}' must use root-relative paths.`)
      continue
    }
    if (elsewhere) {
      const shadowing = shadowedBy(docsRoot, redirect.from)
      if (shadowing) errors.push(shadowing)
      continue
    }
    // `/old/*` to `/new/:splat` moves a whole section: the new folder must exist and the old must not.
    if (redirect.from.endsWith('/*') && redirect.to.endsWith('/:splat')) {
      const from = redirect.from.slice(0, -'*'.length)
      const to = redirect.to.slice(0, -':splat'.length)
      if (existsSync(join(docsRoot, from))) {
        errors.push(`Redirect source '${redirect.from}' still has pages and would shadow them.`)
      }
      if (!existsSync(join(docsRoot, to))) {
        errors.push(`Redirect '${redirect.from}' targets missing section '${to}'.`)
      }
      continue
    }
    if (routeExists(docsRoot, redirect.from)) {
      errors.push(`Redirect source '${redirect.from}' still has a page and would shadow it.`)
    }
    if (!routeExists(docsRoot, redirect.to)) {
      errors.push(`Redirect '${redirect.from}' targets missing page '${redirect.to}'.`)
    }
  }

  return errors
}

function canonicalMarkdownPaths(
  docsRoot: string,
  localePrefixes: readonly string[],
  markdownFiles: string[]
): string[] {
  const localeDirectories = new Set(localePrefixes)
  return markdownFiles
    .map((file) => relative(docsRoot, file))
    .filter((path) => !localeDirectories.has(path.split(sep)[0] ?? ''))
    .sort()
}

function localeMissingPages(
  docsRoot: string,
  localePrefixes: readonly string[],
  canonicalPaths: string[]
): Record<string, string[]> {
  return Object.fromEntries(
    localePrefixes.map((locale) => [
      locale,
      canonicalPaths.filter((path) => !existsSync(join(docsRoot, locale, path)))
    ])
  )
}

function localePlaceholderPages(
  docsRoot: string,
  localePrefixes: readonly string[],
  canonicalPaths: string[]
): Record<string, string[]> {
  if (localePrefixes.length < 2) {
    return Object.fromEntries(localePrefixes.map((locale) => [locale, []]))
  }
  const pathsByContent = new Map<string, Map<string, string[]>>()

  for (const locale of localePrefixes) {
    for (const path of canonicalPaths) {
      const localizedPath = join(docsRoot, locale, path)
      if (!existsSync(localizedPath)) continue
      const content = readFileSync(localizedPath, 'utf8')
      const localePaths = pathsByContent.get(content) ?? new Map<string, string[]>()
      const locales = localePaths.get(path) ?? []
      locales.push(locale)
      localePaths.set(path, locales)
      pathsByContent.set(content, localePaths)
    }
  }

  const placeholders = Object.fromEntries(localePrefixes.map((locale) => [locale, [] as string[]]))
  for (const localePaths of pathsByContent.values()) {
    for (const [path, locales] of localePaths) {
      if (locales.length !== localePrefixes.length) continue
      for (const locale of locales) placeholders[locale]?.push(path)
    }
  }
  for (const paths of Object.values(placeholders)) paths.sort()
  return placeholders
}

function markdownProse(source: string): string {
  const text: string[] = []
  const tree = fromMarkdown(source) as Root
  visit(tree, 'text', (node) => text.push(node.value))
  return text.join(' ')
}

function localeSuspectPages(
  docsRoot: string,
  localePrefixes: readonly string[],
  markdownFiles: string[]
): Record<string, string[]> {
  return Object.fromEntries(
    localePrefixes.map((locale) => {
      const expectedLanguage = LOCALE_LANGUAGE_CODES[locale]
      if (!expectedLanguage) return [locale, []]
      const localeRoot = join(docsRoot, locale)
      const suspects = markdownFiles
        .filter((file) => file.startsWith(`${localeRoot}${sep}`))
        .filter((file) => {
          const prose = markdownProse(readFileSync(file, 'utf8'))
          if (prose.split(/\s+/).length < 80) return false
          const detected = franc(prose, { minLength: 80, only: [expectedLanguage, 'eng'] })
          return detected === 'eng'
        })
        .map((file) => relative(localeRoot, file))
        .sort()
      return [locale, suspects]
    })
  )
}

const GUIDE_IMAGE = /<GuideImage\b[^>]*>/g

/** Guide pictures need alt text, and a file for each theme of every picture they name. */
function validateGuideImages(docsRoot: string, markdownFiles: readonly string[]): string[] {
  const errors: string[] = []
  for (const file of markdownFiles) {
    const page = relative(docsRoot, file)
    // The tags the page renders, not those its code examples show.
    const markup: string[] = []
    visit(fromMarkdown(readFileSync(file, 'utf8')) as Root, 'html', (node) => {
      markup.push(node.value)
    })
    for (const [tag] of markup.join('\n').matchAll(GUIDE_IMAGE)) {
      if (!/\salt="[^"]+"/.test(tag)) errors.push(`${page} has a guide picture without alt text.`)
      for (const [, name] of tag.matchAll(/\s(?:name|other)="([^"]+)"/g)) {
        for (const theme of ['light', 'dark']) {
          const image = `public/guide/${name}/${theme}.webp`
          if (!existsSync(join(docsRoot, image))) errors.push(`${page} shows missing '${image}'.`)
        }
      }
    }
  }
  return errors
}

const KEYS = /<Keys\b[^>]*>/g
/** Key names of two words; `Keys` splits on spaces, so they take a non-breaking space. */
const TWO_WORD_KEY = /\b(?:Page (?:Up|Down)|Caps Lock|Num Lock|Scroll Lock|Print Screen)\b/

/** `Keys` shows one key per space-separated name, so a two-word key must not contain a space. */
function validateKeys(docsRoot: string, markdownFiles: readonly string[]): string[] {
  const errors: string[] = []
  for (const file of markdownFiles) {
    const markup: string[] = []
    // A block body: a number returned to `visit` is read as the index to go on from.
    visit(fromMarkdown(readFileSync(file, 'utf8')) as Root, 'html', (node) => {
      markup.push(node.value)
    })
    for (const [tag] of markup.join('\n').matchAll(KEYS)) {
      const key = TWO_WORD_KEY.exec(tag)?.[0]
      if (key) {
        errors.push(
          `${relative(docsRoot, file)} splits '${key}' into two keys; join it with a non-breaking space.`
        )
      }
    }
  }
  return errors
}

function validateSidebarLinks(docsRoot: string, sidebarLinks: readonly string[]): string[] {
  const errors: string[] = []
  for (const link of new Set(sidebarLinks)) {
    if (!link.startsWith('/') || EXTERNAL_SCHEMES.test(link) || routeExists(docsRoot, link))
      continue
    errors.push(`Sidebar links to missing page '${link}'.`)
  }
  return errors
}

export function checkDocsIntegrity(options: DocsIntegrityOptions): DocsIntegrityResult {
  const docsRoot = normalize(options.docsRoot)
  const markdownFiles = walkMarkdown(docsRoot)
  const canonicalPaths = canonicalMarkdownPaths(docsRoot, options.localePrefixes, markdownFiles)
  const placeholders = localePlaceholderPages(docsRoot, options.localePrefixes, canonicalPaths)
  const placeholderErrors = Object.entries(placeholders).flatMap(([locale, paths]) =>
    paths.map(
      (path) =>
        `${locale}/${path} is identical across every locale and must use the canonical English page instead.`
    )
  )
  const suspects = localeSuspectPages(docsRoot, options.localePrefixes, markdownFiles)
  const suspectErrors = Object.entries(suspects).flatMap(([locale, paths]) =>
    paths.map(
      (path) =>
        `${locale}/${path} is detected as English and must be translated or use the canonical English page.`
    )
  )
  const errors = [
    ...validateMarkdownLinks(docsRoot, markdownFiles),
    ...validateSidebarLinks(docsRoot, options.sidebarLinks),
    ...validateRedirects(docsRoot, options.redirectsPath),
    ...validateGuideImages(docsRoot, markdownFiles),
    ...validateKeys(docsRoot, markdownFiles),
    ...placeholderErrors,
    ...suspectErrors
  ].sort()

  return {
    canonicalPageCount: canonicalPaths.length,
    errors,
    localeMissingPages: localeMissingPages(docsRoot, options.localePrefixes, canonicalPaths),
    localePlaceholderPages: placeholders,
    localeSuspectPages: suspects,
    markdownFiles
  }
}
