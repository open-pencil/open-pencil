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
 * longer name is taken down, and so are the files' hosts used longest ago, past `MAX_FILE_HOSTS`,
 * each once nothing is at work with it.
 */
export function startedHost(name: string, onChanged: () => void): ComponentHost {
  const host = hosts.get(name) ?? createNamedHost(name, { onChanged })
  // Set again, so it is the one used last.
  hosts.delete(name)
  hosts.set(name, host)
  retire(name)
  return host
}

/** The hosts that have answered something: a frame of a server that is not there never does. */
const answered = new WeakSet<ComponentHost>()

/** Records that `host` answered what it was asked, and so tells of what changes in it. */
export function hostAnswered(host: ComponentHost): void {
  answered.add(host)
}

/** Whether the host named `name` is started and has answered, and so tells of what changes in it. */
export function isHostFollowed(name: string): boolean {
  const host = hosts.get(name)
  return host !== undefined && answered.has(host)
}

/** How many callers are at work with each host, which stays started until the last is done. */
const users = new Map<ComponentHost, number>()

/**
 * Takes down the hosts no longer wanted, other than the one named `keep` and those still in use:
 * a project's at an address the settings no longer name, and the files' used longest ago.
 */
function retire(keep?: string): void {
  const project = projectHostName()
  let files = [...hosts.keys()].filter(isFileHost).length
  for (const [other, started] of hosts) {
    const stale = isFileHost(other) ? files > MAX_FILE_HOSTS : other !== project
    if (other === keep || !stale || users.has(started)) continue
    if (isFileHost(other)) files -= 1
    started.dispose()
    hosts.delete(other)
  }
}

/**
 * Runs `work` with the host named `name`, started if it is not, which stays started until `work`
 * settles however many other hosts start meanwhile.
 */
export async function withStartedHost<T>(
  name: string,
  onChanged: () => void,
  work: (host: ComponentHost) => Promise<T>
): Promise<T> {
  const host = startedHost(name, onChanged)
  users.set(host, (users.get(host) ?? 0) + 1)
  try {
    const done = await work(host)
    answered.add(host)
    return done
  } finally {
    const left = (users.get(host) ?? 1) - 1
    if (left > 0) users.set(host, left)
    else {
      users.delete(host)
      if (stopping.delete(host)) host.dispose()
      retire()
    }
  }
}

/** The hosts taken out of the pool while still in use, each taken down once its last user is done. */
const stopping = new Set<ComponentHost>()

/**
 * Takes `host` out of the pool where it is still the one named `name`, so the next caller starts
 * another, and takes it down once nothing is at work with it.
 */
export function stopHost(name: string, host: ComponentHost): void {
  if (hosts.get(name) === host) hosts.delete(name)
  if (users.has(host)) stopping.add(host)
  else host.dispose()
}
