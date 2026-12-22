import { expect, test } from 'bun:test'

import { cliPlatforms, selectPlatforms } from '#release/cli-binary/catalog'
import { desktopBuilds } from '#release/native/catalog'

test('the CLI ships on every desktop platform, and on musl', () => {
  const desktop = desktopBuilds.map(({ label }) => label.replace('macos', 'darwin'))
  expect(cliPlatforms.map(({ name }) => name).sort()).toEqual([...desktop, 'linux-x64-musl'].sort())
})

test('platforms are picked by name', () => {
  expect(selectPlatforms('linux-x64,linux-x64-musl').map(({ target }) => target)).toEqual([
    'bun-linux-x64',
    'bun-linux-x64-musl'
  ])
  expect(selectPlatforms('containers').map(({ name }) => name)).toEqual([
    'linux-x64',
    'linux-x64-musl'
  ])
  expect(selectPlatforms('runners')).toHaveLength(cliPlatforms.length - 2)
  expect(() => selectPlatforms('plan9')).toThrow('Unknown CLI platform "plan9"')
})
