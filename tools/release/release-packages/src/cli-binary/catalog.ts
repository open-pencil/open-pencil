import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** A platform the CLI is compiled for, and where its program is run before it ships. */
export interface CLIPlatform {
  /** `<os>-<cpu>`, with `-musl` for Linux systems built on it, such as Alpine. */
  name: string
  /** The target as Bun names it. */
  target: string
  /** The GitHub runner that runs the program. */
  runner: string
  /** The bare image a Linux program runs in, which holds nothing of this repository. */
  image: string
}

/**
 * The desktop app's platforms (`native/catalog.ts`), and Linux on musl for CI containers, which
 * runs in Node's Alpine image: the program needs the libstdc++ bare Alpine lacks.
 */
export const cliPlatforms: readonly CLIPlatform[] = [
  { name: 'darwin-arm64', target: 'bun-darwin-arm64', runner: 'macos-latest', image: '' },
  { name: 'darwin-x64', target: 'bun-darwin-x64', runner: 'macos-15-intel', image: '' },
  { name: 'windows-x64', target: 'bun-windows-x64', runner: 'windows-latest', image: '' },
  { name: 'windows-arm64', target: 'bun-windows-arm64', runner: 'windows-11-arm', image: '' },
  {
    name: 'linux-x64',
    target: 'bun-linux-x64',
    runner: 'ubuntu-latest',
    image:
      'debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c'
  },
  {
    name: 'linux-x64-musl',
    target: 'bun-linux-x64-musl',
    runner: 'ubuntu-latest',
    image: 'node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33'
  }
]

/**
 * The platforms a comma-separated list names, or a group: `all`, `containers` for those run in a
 * container, and `runners` for those run on a runner's own system.
 */
export function selectPlatforms(names: string): readonly CLIPlatform[] {
  if (names === 'all') return cliPlatforms
  if (names === 'containers') return cliPlatforms.filter(({ image }) => image)
  if (names === 'runners') return cliPlatforms.filter(({ image }) => !image)
  return names.split(',').map((name) => {
    const platform = cliPlatforms.find((candidate) => candidate.name === name)
    if (!platform) throw new Error(`Unknown CLI platform "${name}"`)
    return platform
  })
}

/**
 * The platforms whose npm package the workspace at `root` declares, which its release must ship:
 * none in a tag from before the packages, which a release is rebuilt from with today's tooling.
 */
export function declaredPlatforms(root: string): readonly CLIPlatform[] {
  return cliPlatforms.filter(({ name }) =>
    existsSync(join(root, CLI_PROGRAMS_FOLDER, name, 'package.json'))
  )
}

/** The folder of the platforms' npm packages, each of which ships its platform's program. */
export const CLI_PROGRAMS_FOLDER = 'packages/cli-programs'

/** The npm package that ships a platform's program, which `@open-pencil/cli` depends on. */
export function programPackage(platform: CLIPlatform): string {
  return `@open-pencil/cli-${platform.name}`
}

/** Where a platform's program lies in the folder of the packages, which is where it ships. */
export function programPath(platform: CLIPlatform): string {
  return `${platform.name}/${programFile(platform)}`
}

/** Where a platform's program lies in its npm package. */
export function programFile(platform: CLIPlatform): string {
  const extension = platform.name.startsWith('windows') ? '.exe' : ''
  return `dist/openpencil${extension}`
}

/** Where the third-party notices of a platform's program lie, beside it. */
export function programNoticesPath(platform: CLIPlatform): string {
  return `${platform.name}/dist/THIRD-PARTY-NOTICES.md`
}
