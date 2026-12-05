import type { FontManager } from '#core/text/font/manager'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

const editor = useEditorSetup('/?test&no-chrome&no-rulers')

test('loads document font families from the browser provider before rendering', async () => {
  test.setTimeout(60_000)
  const textModule = await pageModule<{ fontManager: FontManager }>(
    editor.page,
    '/packages/core/src/text/index.ts'
  )
  const result = await textModule.evaluate(async ({ fontManager }) => {
    fontManager.setOnlineFontProviders({
      google: false,
      fontsource: true,
      bunny: false,
      fontshare: false
    })
    return Promise.all(
      ['Geist', 'Geist Mono', 'Roboto Mono'].map(async (family) => {
        const data = await fontManager.loadRemoteFont(family, 'Regular', 'Browser font')
        return {
          family,
          bytes: data?.byteLength ?? 0,
          source: fontManager.loadedFontSource(family, 'Regular')
        }
      })
    )
  })

  expect(result).toEqual([
    { family: 'Geist', bytes: expect.any(Number), source: 'fontsource' },
    { family: 'Geist Mono', bytes: expect.any(Number), source: 'fontsource' },
    { family: 'Roboto Mono', bytes: expect.any(Number), source: 'fontsource' }
  ])
  for (const face of result) expect(face.bytes).toBeGreaterThan(1_000)
})
