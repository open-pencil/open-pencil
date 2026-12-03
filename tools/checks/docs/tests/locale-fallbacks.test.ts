import { describe, expect, test } from 'bun:test'

import {
  localeLink,
  untranslatedPageRedirects,
  withRedirectRules
} from '#docs-config/locale-fallbacks'

/** The page the language menu is shown on, as far as `localeLink` reads it. */
function onPage(relativePath: string, localeIndex: string, translations?: string[], hash = '') {
  const data = { frontmatter: { value: { translations } }, localeIndex: { value: localeIndex } }
  return (targetLocale: string) => localeLink(data, { data: { relativePath }, hash }, targetLocale)
}

describe('untranslated page redirects', () => {
  const pages = [
    'index.md',
    'de/index.md',
    'fr/index.md',
    'cloud/index.md',
    'user-guide/files.md',
    'de/user-guide/files.md',
    'development/roadmap.md'
  ]

  test('sends each missing translation to its English page', () => {
    expect(untranslatedPageRedirects(pages, ['de', 'fr'])).toEqual([
      '/de/cloud /cloud/ 302',
      '/de/development/roadmap /development/roadmap 302',
      '/fr/cloud /cloud/ 302',
      '/fr/development/roadmap /development/roadmap 302',
      '/fr/user-guide/files /user-guide/files 302'
    ])
  })

  test('leaves a page only a locale has alone', () => {
    expect(untranslatedPageRedirects(['de/user-guide/only-here.md'], ['de', 'fr'])).toEqual([])
  })
})

describe('redirect rules added to the site file', () => {
  test('go ahead of the wildcard rules', () => {
    const file = ['# Moves', '/old /new 301', '# Sections', '/a/* /b/:splat 301', ''].join('\n')
    expect(withRedirectRules(file, ['/de/x /x 302']).split('\n')).toEqual([
      '# Moves',
      '/old /new 301',
      '# Sections',
      '/de/x /x 302',
      '/a/* /b/:splat 301',
      ''
    ])
  })

  test('go at the end of a file without wildcard rules', () => {
    expect(withRedirectRules('/old /new 301', ['/de/x /x 302'])).toBe('/old /new 301\n/de/x /x 302')
  })

  test('leave out a source the file already redirects', () => {
    const file = '/de/x /de/y 301\n'
    expect(withRedirectRules(file, ['/de/x /x 302'])).toBe(file)
  })

  test('refuse more plain rules than Cloudflare reads', () => {
    const rules = Array.from({ length: 2001 }, (_, index) => `/de/${index} /${index} 302`)
    expect(() => withRedirectRules('', rules)).toThrow('2001 plain rules')
  })
})

describe('language menu links', () => {
  test('keep the page where the target language has it', () => {
    const link = onPage('user-guide/files.md', 'root', ['root', 'de'], '#save')
    expect(link('de')).toBe('/de/user-guide/files#save')
  })

  test('go back to the English page from a translation', () => {
    const link = onPage('de/developers/index.md', 'de', ['root', 'de'])
    expect(link('root')).toBe('/developers/')
  })

  test('go to the language home where the page has no translation', () => {
    const link = onPage('cloud/ai.md', 'root', ['root'])
    expect(link('fr')).toBe('/fr/')
  })

  test('go to the language home from a page that was not found', () => {
    expect(onPage('404.md', 'root')('de')).toBe('/de/')
  })
})
