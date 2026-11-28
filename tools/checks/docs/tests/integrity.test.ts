import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { checkDocsIntegrity } from '../src/integrity'

async function fixture() {
  const docsRoot = await mkdtemp(join(tmpdir(), 'open-pencil-docs-integrity-'))
  await mkdir(join(docsRoot, 'public'), { recursive: true })
  return docsRoot
}

async function write(path: string, content = '# Page') {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content, 'utf8')
}

function check(docsRoot: string, sidebarLinks: string[] = []) {
  return checkDocsIntegrity({
    docsRoot,
    localePrefixes: ['ru'],
    redirectsPath: join(docsRoot, 'public/_redirects'),
    sidebarLinks
  })
}

describe('checkDocsIntegrity', () => {
  test('accepts valid Markdown, sidebars, redirects, and incomplete locales', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'index.md'), '[Page](/page)')
    await write(join(docsRoot, 'page.md'))
    await write(join(docsRoot, 'ru/index.md'))
    await write(join(docsRoot, 'legacy.md'))
    await writeFile(join(docsRoot, 'public/_redirects'), '/old /page 301\n', 'utf8')

    const result = check(docsRoot, ['/page'])

    expect(result.errors).toEqual([])
    expect(result.localeMissingPages.ru).toEqual(['legacy.md', 'page.md'])
  })

  test('rejects guide pictures without alt text or a file for each theme', async () => {
    const docsRoot = await fixture()
    await writeFile(join(docsRoot, 'public/_redirects'), '', 'utf8')
    await write(join(docsRoot, 'public/guide/page/whole/light.webp'))
    await write(join(docsRoot, 'public/guide/page/whole/dark.webp'))
    await write(join(docsRoot, 'public/guide/page/half/light.webp'))
    await write(
      join(docsRoot, 'page.md'),
      '<GuideImage name="page/whole" other="page/half" alt="A menu" />'
    )
    await write(join(docsRoot, 'silent.md'), '<GuideImage name="page/whole" />')
    await write(join(docsRoot, 'example.md'), '```md\n<GuideImage name="none" />\n```')

    expect(check(docsRoot).errors.toSorted()).toEqual([
      "page.md shows missing 'public/guide/page/half/dark.webp'.",
      'silent.md has a guide picture without alt text.'
    ])
  })

  test('rejects pages copied identically into every locale', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'index.md'), '# English')
    await write(join(docsRoot, 'ru/index.md'), '# Русский')
    await write(join(docsRoot, 'fr/index.md'), '# Français')
    await write(join(docsRoot, 'page.md'), '# Canonical page')
    await write(join(docsRoot, 'ru/page.md'), '# English placeholder')
    await write(join(docsRoot, 'fr/page.md'), '# English placeholder')
    await writeFile(join(docsRoot, 'public/_redirects'), '', 'utf8')

    const result = checkDocsIntegrity({
      docsRoot,
      localePrefixes: ['ru', 'fr'],
      redirectsPath: join(docsRoot, 'public/_redirects'),
      sidebarLinks: []
    })

    expect(result.localePlaceholderPages).toEqual({ ru: ['page.md'], fr: ['page.md'] })
    expect(result.errors).toEqual([
      'fr/page.md is identical across every locale and must use the canonical English page instead.',
      'ru/page.md is identical across every locale and must use the canonical English page instead.'
    ])
  })

  test('rejects substantial localized pages detected as English', async () => {
    const docsRoot = await fixture()
    const english = Array.from(
      { length: 20 },
      () => 'This localized page contains English documentation that should not be published here.'
    ).join(' ')
    await write(join(docsRoot, 'index.md'), '# English')
    await write(
      join(docsRoot, 'ru/index.md'),
      `# Русский\n\n${'Это русская документация. '.repeat(80)}`
    )
    await write(join(docsRoot, 'ru/page.md'), english)
    await writeFile(join(docsRoot, 'public/_redirects'), '', 'utf8')

    const result = check(docsRoot)

    expect(result.localeSuspectPages.ru).toEqual(['page.md'])
    expect(result.errors).toEqual([
      'ru/page.md is detected as English and must be translated or use the canonical English page.'
    ])
  })

  test('uses Markdown syntax instead of treating code parentheses as links', async () => {
    const docsRoot = await fixture()
    const markdown = [
      '`call(not-a-link)`',
      '',
      '```ts',
      'call(still-not-a-link)',
      '```',
      '',
      '[Page][page]',
      '',
      '[page]: /page'
    ].join('\n')
    await write(join(docsRoot, 'index.md'), markdown)
    await write(join(docsRoot, 'page.md'))
    await writeFile(join(docsRoot, 'public/_redirects'), '/old /page 301\n', 'utf8')

    expect(check(docsRoot).errors).toEqual([])
  })

  test('rejects a plain redirect after a wildcard, which Cloudflare would count as dynamic', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'page.md'))
    await write(join(docsRoot, 'next/page.md'))
    await writeFile(
      join(docsRoot, 'public/_redirects'),
      '/before /page 301\n/old/* /next/:splat 301\n/after /page 301\n',
      'utf8'
    )

    expect(check(docsRoot).errors).toEqual([
      "Redirect '/after' follows the wildcard rule '/old/*'; put wildcard rules last."
    ])
  })

  test('rejects a two-word key that Keys would show as two keys', async () => {
    const docsRoot = await fixture()
    await writeFile(join(docsRoot, 'public/_redirects'), '', 'utf8')
    await write(
      join(docsRoot, 'page.md'),
      'Press <Keys mac="Page Down" other="Page\u00a0Down" /> or <Keys mac="⌘ Z" other="Ctrl Z" />.'
    )

    expect(check(docsRoot).errors).toEqual([
      "page.md splits 'Page Down' into two keys; join it with a non-breaking space."
    ])
  })

  test('reports missing Markdown and sidebar targets', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'index.md'), '[Missing](./missing)')
    await writeFile(join(docsRoot, 'public/_redirects'), '', 'utf8')

    expect(check(docsRoot, ['/also-missing']).errors).toEqual([
      "Sidebar links to missing page '/also-missing'.",
      "index.md links to missing target './missing'."
    ])
  })

  test('checks a moved section by its folders', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'index.md'))
    await write(join(docsRoot, 'new/page.md'))
    await write(join(docsRoot, 'kept/page.md'))
    await writeFile(
      join(docsRoot, 'public/_redirects'),
      '/old/* /new/:splat 301\n/kept/* /new/:splat 301\n/gone/* /missing/:splat 301\n',
      'utf8'
    )

    expect(check(docsRoot).errors).toEqual([
      "Redirect '/gone/*' targets missing section '/missing/'.",
      "Redirect source '/kept/*' still has pages and would shadow them."
    ])
  })

  test('sends a page to another site only by HTTPS, and never over a page of its own', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'kept.md'))
    await write(join(docsRoot, 'guide/start.md'))
    await writeFile(
      join(docsRoot, 'public/_redirects'),
      [
        '/pricing https://billing.example/pricing 302',
        '/plain http://billing.example/pricing 302',
        '/kept https://billing.example/kept 302',
        '/guide/* https://billing.example/:splat 302',
        '/moved/* https://billing.example/:splat 302'
      ].join('\n'),
      'utf8'
    )

    expect(check(docsRoot).errors).toEqual([
      "Redirect '/plain' must use root-relative paths.",
      "Redirect source '/guide/*' still has pages and would shadow them.",
      "Redirect source '/kept' still has a page and would shadow it."
    ])
  })

  test('reports invalid, duplicate, shadowing, and missing redirect targets', async () => {
    const docsRoot = await fixture()
    await write(join(docsRoot, 'old.md'))
    await write(join(docsRoot, 'index.md'))
    await writeFile(
      join(docsRoot, 'public/_redirects'),
      ['/old /missing 301', '/old / 302', '/bad / 999'].join('\n'),
      'utf8'
    )

    expect(check(docsRoot).errors).toEqual([
      "Redirect '/bad' has unsupported status '999'.",
      "Redirect '/old' is duplicated.",
      "Redirect '/old' targets missing page '/missing'.",
      "Redirect source '/old' still has a page and would shadow it.",
      "Redirect source '/old' still has a page and would shadow it."
    ])
  })
})
