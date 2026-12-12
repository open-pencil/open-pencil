import { describe, expect, test } from 'bun:test'

import { isWebKitGTK } from '#vue/shared/engine'

const WEBKITGTK =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const CHROME_LINUX =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'

describe('isWebKitGTK', () => {
  test('recognizes WebKit on Linux and nothing else', () => {
    expect(isWebKitGTK({ platform: 'Linux x86_64', userAgent: WEBKITGTK })).toBe(true)
    expect(isWebKitGTK({ platform: 'Linux x86_64', userAgent: CHROME_LINUX })).toBe(false)
    expect(isWebKitGTK({ platform: 'Linux x86_64', userAgent: FIREFOX_LINUX })).toBe(false)
    expect(isWebKitGTK({ platform: 'MacIntel', userAgent: SAFARI_MAC })).toBe(false)
  })
})
