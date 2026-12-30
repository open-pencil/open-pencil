/**
 * The component host frame's script (`document.ts`): compiles the components the editor sends,
 * mounts them with their framework, and answers with what they rendered. The frame has an opaque
 * origin and no network, so a component here has no dependencies but its framework.
 */
import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import { HOST_ROOT_ID } from '@/app/code/components/host/document'
import {
  HOST_READY,
  HOST_RESULT,
  hostRequestSchema,
  type HostAction,
  type HostResult,
  type HostSuccess
} from '@/app/code/components/host/schema'

import { compileComponent, evaluateComponent } from './compile'
import { FRAMEWORK_MODULES, mountComponent, type MountedComponent } from './mount'
import { snapshot } from './snapshot'

interface Mount {
  element: HTMLElement
  style: HTMLStyleElement
  component: MountedComponent
  /** The slots its source declares. */
  slots: string[]
}

const mounts = new Map<string, Mount>()
let mountCount = 0

/** Pictures and fonts the render asked for, so the snapshot is of the component as it settles. */
async function settled(element: Element): Promise<void> {
  await document.fonts.ready
  await Promise.all(
    Array.from(element.querySelectorAll('img'), (image) => image.decode().catch(() => undefined))
  )
}

function drop(id: string): void {
  const mount = mounts.get(id)
  if (!mount) return
  mounts.delete(id)
  mount.component.unmount()
  mount.element.remove()
  mount.style.remove()
}

async function run(action: HostAction): Promise<Pick<HostSuccess, 'snapshot' | 'props' | 'slots'>> {
  if (action.action === 'unmount') {
    drop(action.mount)
    return {}
  }
  if (action.action === 'update') {
    const mount = mounts.get(action.mount)
    if (!mount) throw new Error('The component is not mounted.')
    await mount.component.update(action.props, action.slots ?? [])
    await settled(mount.element)
    return {
      snapshot: action.reads === false ? undefined : await snapshot(mount.element),
      props: mount.component.props,
      slots: mount.slots
    }
  }

  drop(action.mount)
  const root = document.getElementById(HOST_ROOT_ID) ?? document.body
  const compiled = compileComponent(
    action.framework,
    action.source,
    action.filename,
    `c${++mountCount}`
  )
  const component = evaluateComponent(compiled.code, FRAMEWORK_MODULES[action.framework])
  if (component === undefined) throw new Error('The file has no default export to mount.')
  const style = document.createElement('style')
  style.textContent = compiled.css
  document.head.append(style)
  const element = document.createElement('div')
  root.append(element)
  try {
    const mounted = await mountComponent(
      action.framework,
      component,
      element,
      action.props,
      action.slots ?? []
    )
    mounts.set(action.mount, { element, style, component: mounted, slots: compiled.slots })
    await settled(element)
    return {
      snapshot: action.reads === false ? undefined : await snapshot(element),
      props: mounted.props,
      slots: compiled.slots
    }
  } catch (error) {
    if (!mounts.has(action.mount)) {
      element.remove()
      style.remove()
    }
    throw error
  }
}

addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.source !== parent) return
  const message = v.safeParse(hostRequestSchema, event.data)
  if (!message.success) return
  const { id, request } = message.output
  const report = (result: HostResult) => parent.postMessage(result, '*')
  void run(request).then(
    (result) => report({ type: HOST_RESULT, id, ok: true, ...result }),
    (error: unknown) => report({ type: HOST_RESULT, id, ok: false, error: errorMessage(error) })
  )
})
parent.postMessage({ type: HOST_READY }, '*')
