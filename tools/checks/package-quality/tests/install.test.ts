import { expect, test } from 'bun:test'

import { installsHere } from '#package-quality/smoke/install'

const ALPINE = { os: 'linux', cpu: 'x64', libc: 'musl' }
const MAC = { os: 'darwin', cpu: 'arm64', libc: null }

test('a package without system lists installs everywhere', () => {
  expect(installsHere({}, ALPINE)).toBe(true)
  expect(installsHere({}, MAC)).toBe(true)
})

test("a platform's package installs only on its system and C library", () => {
  const musl = { os: ['linux'], cpu: ['x64'], libc: ['musl'] }
  expect(installsHere(musl, ALPINE)).toBe(true)
  expect(installsHere(musl, { ...ALPINE, libc: 'glibc' })).toBe(false)
  expect(installsHere(musl, { ...ALPINE, cpu: 'arm64' })).toBe(false)
  expect(installsHere({ os: ['darwin'], cpu: ['arm64'] }, MAC)).toBe(true)
})

test('excluded systems, and a C library off Linux, are refused as npm refuses them', () => {
  expect(installsHere({ os: ['!win32'] }, MAC)).toBe(true)
  expect(installsHere({ os: ['!darwin'] }, MAC)).toBe(false)
  expect(installsHere({ libc: ['!musl'] }, MAC)).toBe(false)
})
