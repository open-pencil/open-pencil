import { renderUsage, type ArgsDef, type CommandDef, type CommandMeta } from 'citty'
import { mapValues } from 'es-toolkit'

import { resolved } from './failures'

/** Each subcommand's parent as its usage names it: every command above it, `openpencil` first. */
const usageParents = new WeakMap<object, CommandMeta>()

/**
 * The command, with every subcommand under it named in its usage by all the commands above it,
 * as `showUsage` prints it. citty names only the immediate parent, so `openpencil diff apply
 * --help` would print `diff apply`.
 */
export function withCommandPaths<T extends ArgsDef>(
  command: CommandDef<T>,
  path: readonly string[] = [],
  version?: string
): CommandDef<T> {
  const { subCommands } = command
  if (!subCommands) return command
  return {
    ...command,
    subCommands: async () => {
      const meta = await resolved(command.meta ?? {})
      const own = [...path, meta.name ?? '']
      const parent = { name: own.join(' '), version: version ?? meta.version }
      return mapValues(await resolved(subCommands), (sub) => async () => {
        const child = withCommandPaths(await resolved(sub), own, parent.version)
        usageParents.set(child, parent)
        return child
      })
    }
  }
}

/** citty's usage of a command, naming it as `withCommandPaths` recorded. */
export async function showUsage<T extends ArgsDef>(
  command: CommandDef<T>,
  parent?: CommandDef<T>
): Promise<void> {
  const named = usageParents.get(command)
  console.log(
    `${named ? await renderUsage(command, { meta: named }) : await renderUsage(command, parent)}\n`
  )
}
