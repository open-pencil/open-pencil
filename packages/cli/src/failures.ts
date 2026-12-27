import type { ArgsDef, CommandDef, Resolvable, SubCommandsDef } from 'citty'
import { mapValues } from 'es-toolkit'

import { printError } from '#cli/format'

/** A citty value that may be given as a function or a promise, resolved. */
export async function resolved<T extends object>(value: Resolvable<T>): Promise<T> {
  return typeof value === 'function' ? value() : value
}

/**
 * The command, and every subcommand under it, with a failure of its run printed as its message,
 * as `printError` writes it, and the process exiting with status 1. citty's `runMain` prints anything a
 * run throws with its stack trace; usage errors it raises itself, before a run, still show the
 * usage.
 */
export function reportingFailures<T extends ArgsDef>(command: CommandDef<T>): CommandDef<T> {
  const { run, subCommands } = command
  return {
    ...command,
    subCommands:
      subCommands &&
      (async (): Promise<SubCommandsDef> =>
        mapValues(
          await resolved(subCommands),
          (sub) => async () => reportingFailures(await resolved(sub))
        )),
    run:
      run &&
      (async (context) => {
        try {
          return await run(context)
        } catch (error) {
          printError(error)
          return process.exit(1)
        }
      })
  }
}
