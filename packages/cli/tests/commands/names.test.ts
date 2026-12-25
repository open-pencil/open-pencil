import { expect, test } from 'bun:test'

import { runCLI } from '#cli-tests/helpers/run'
import type { ArgsDef, CommandDef, Resolvable, SubCommandsDef } from 'citty'

import { COMMANDS } from '#cli/commands'

function resolve<T>(value: Resolvable<T>): Promise<T> {
  return Promise.resolve(typeof value === 'function' ? (value as () => T | Promise<T>)() : value)
}

/** Each command under `commands` by its path, with the name its usage prints. */
async function commandNames(
  commands: SubCommandsDef,
  path: string[] = []
): Promise<Array<{ path: string; name: string | undefined }>> {
  const names = await Promise.all(
    Object.entries(commands).map(async ([key, resolvable]) => {
      const command: CommandDef<ArgsDef> = await resolve(resolvable)
      const meta = command.meta === undefined ? undefined : await resolve(command.meta)
      const own = { path: [...path, key].join(' '), name: meta?.name }
      const children =
        command.subCommands === undefined
          ? []
          : await commandNames(await resolve(command.subCommands), [...path, key])
      return [own, ...children]
    })
  )
  return names.flat()
}

// citty prints a command without a name as the script that runs it, such as a compiled
// program's `/$bunfs/root/openpencil`.
test('every command is named as it is typed', async () => {
  for (const { path, name } of await commandNames(COMMANDS)) {
    expect({ path, name }).toEqual({ path, name: path.split(' ').at(-1) })
  }
})

test("a command's usage names it with every command above it, not the script", async () => {
  for (const [args, usage] of [
    [['eval', '--help'], 'openpencil eval [OPTIONS]'],
    [['diff', 'apply', '--help'], 'openpencil diff apply [OPTIONS]']
  ] as const) {
    const { stdout, exitCode } = await runCLI([...args])
    expect(exitCode).toBe(0)
    expect(stdout).toContain(usage)
  }
})
