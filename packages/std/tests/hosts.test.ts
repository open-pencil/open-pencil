import { expect, test } from 'bun:test'

import { isLoopbackHostname } from '#std/hosts'

test('this computer goes by its name and its addresses, as a URL writes them', () => {
  for (const address of ['http://localhost:5173', 'http://127.0.0.1', 'http://[::1]:8080']) {
    expect(isLoopbackHostname(new URL(address).hostname)).toBe(true)
  }
  for (const address of ['http://localhost.example', 'http://app.localhost', 'http://10.0.0.1']) {
    expect(isLoopbackHostname(new URL(address).hostname)).toBe(false)
  }
})
