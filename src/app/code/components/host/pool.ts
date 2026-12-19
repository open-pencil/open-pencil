import type { ComponentHost } from '@open-pencil/code-components'

import { createNamedHost, isFileHost, projectHostName } from '@/app/code/components/host'

/**
 * The session's hosts that draw components as layers, by name, the one used longest ago first.
 * A component shown live has a frame of its own in its layer's box instead.
 */
const hosts = new Map<string, ComponentHost>()

/** How many of the editor's own hosts, one for each component file, stay started at once. */
const MAX_FILE_HOSTS = 8

/**
 * The host named `name` (`componentHostName`), started if it is not: the compilers the editor's
 * own carries, for one component file, or a frame of a project's dev server, which calls
 * `onChanged` when the project's files change. A project's host at an address the settings no
 * longer name is taken down, and so are the files' hosts used longest ago, past `MAX_FILE_HOSTS`.
 */
export function startedHost(name: string, onChanged: () => void): ComponentHost {
  const host = hosts.get(name) ?? createNamedHost(name, { onChanged })
  // Set again, so it is the one used last.
  hosts.delete(name)
  hosts.set(name, host)
  const project = projectHostName()
  let files = [...hosts.keys()].filter(isFileHost).length
  for (const [other, started] of hosts) {
    const stale = isFileHost(other) ? files > MAX_FILE_HOSTS : other !== project
    if (other === name || !stale) continue
    if (isFileHost(other)) files -= 1
    started.dispose()
    hosts.delete(other)
  }
  return host
}

/** Takes `host` down, and out of the pool where it is still the one named `name`. */
export function stopHost(name: string, host: ComponentHost): void {
  if (hosts.get(name) === host) hosts.delete(name)
  host.dispose()
}
