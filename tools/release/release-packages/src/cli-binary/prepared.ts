import { basename, join, relative } from 'node:path'

import {
  CLI_PROGRAMS_FOLDER,
  cliPlatforms,
  programNoticesPath,
  programPath,
  type CLIPlatform
} from './catalog'

/**
 * Fails when a platform's package the release publishes lacks its program or the program's
 * third-party notices in its prepared directory, so none ships empty or without the licenses of
 * what it carries. `packageDirectories` are the packages the release publishes.
 */
export async function assertProgramsPrepared(
  prepared: string,
  packageDirectories: readonly string[],
  platforms: readonly CLIPlatform[] = cliPlatforms
): Promise<void> {
  for (const platform of platforms) {
    const directory = `${CLI_PROGRAMS_FOLDER}/${platform.name}`
    if (!packageDirectories.includes(directory)) continue
    for (const path of [programPath(platform), programNoticesPath(platform)]) {
      const file = join(prepared, basename(directory), relative(platform.name, path))
      if (!(await Bun.file(file).exists())) {
        throw new Error(
          `${directory} lacks ${relative(platform.name, path)}; run compile-cli-programs --notices before prepare`
        )
      }
    }
  }
}
