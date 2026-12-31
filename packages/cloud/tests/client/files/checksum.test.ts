import { expect, spyOn, test } from 'bun:test'

import { cloudChecksum } from '#cloud/client/files/checksum'

const HELLO = new TextEncoder().encode('hello')
/** SHA-256 of `hello`, in Base64. */
const HELLO_CHECKSUM = 'LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ='

test('hashes with the browser’s own hashing, and only the bytes given', async () => {
  const within = new TextEncoder().encode('say hello now').subarray(4, 9)
  expect(await cloudChecksum(HELLO)).toBe(HELLO_CHECKSUM)
  expect(await cloudChecksum(within)).toBe(HELLO_CHECKSUM)
})

test('hashes the same on a page without it, as one served over plain HTTP', async () => {
  const subtle = spyOn(globalThis.crypto, 'subtle', 'get').mockReturnValue(undefined as never)
  try {
    expect(await cloudChecksum(HELLO)).toBe(HELLO_CHECKSUM)
    expect(subtle).toHaveBeenCalled()
  } finally {
    subtle.mockRestore()
  }
  expect(globalThis.crypto.subtle).toBeDefined()
})
