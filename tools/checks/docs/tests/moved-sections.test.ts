import { describe, expect, test } from 'bun:test'

import { movedSection } from '#docs-config/theme/moved-sections'

describe('moved sections', () => {
  // `_redirects` sends /user-guide/openpencil-cloud#your-account to /cloud/#your-account.
  test('sends a redirected section on to the page it moved to', () => {
    expect(movedSection('/cloud/', '#your-account')).toBe('/cloud/account')
    expect(movedSection('/cloud/', '#connect-a-server')).toBe('/cloud/connect')
    expect(movedSection('/de/developers/', '#url-scheme')).toBe('/de/developers/url-scheme')
    expect(movedSection('/user-guide/exporting', '#saving-files')).toBe('/user-guide/files#save')
    expect(movedSection('/cloud', '#version-history')).toBe(
      '/cloud/documents#go-back-to-an-earlier-version'
    )
    expect(movedSection('/cloud/documents', '#version-history')).toBe(
      '/cloud/documents#go-back-to-an-earlier-version'
    )
    expect(movedSection('/cloud/self-hosting/', '#connected-apps')).toBe(
      '/cloud/self-hosting/features#connected-apps'
    )
    expect(movedSection('/cloud/self-hosting/', '#cloudflare-workers')).toBe(
      '/cloud/self-hosting/cloudflare'
    )
  })

  test('leaves sections that stayed, and other pages, alone', () => {
    expect(movedSection('/cloud/', '#hosted-or-your-own-server')).toBeNull()
    expect(movedSection('/cloud/', '')).toBeNull()
    expect(movedSection('/cloud/account', '#your-account')).toBeNull()
  })
})
