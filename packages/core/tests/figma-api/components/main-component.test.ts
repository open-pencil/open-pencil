import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

function components() {
  const api = createAPI()
  const first = api.createComponent()
  const second = api.createComponent()
  second.resize(50, 60)
  return { api, first, second }
}

describe('setting mainComponent', () => {
  test('drops the overrides and size that swapComponent keeps', () => {
    const { first, second } = components()
    const set = first.createInstance()
    const swapped = first.createInstance()
    for (const instance of [set, swapped]) {
      instance.resize(33, 44)
      instance.opacity = 0.5
    }
    // `node-types.ts` types it as Figma does, whose component nodes are not proxies.
    set.mainComponent = second
    swapped.swapComponent(second)
    expect(set.mainComponent?.id).toBe(second.id)
    expect([set.width, set.height, set.opacity]).toEqual([50, 60, 1])
    expect([swapped.width, swapped.height, swapped.opacity]).toEqual([33, 44, 0.5])
  })

  test('on a nested instance keeps the size its component gives it', () => {
    const { api, first, second } = components()
    const outer = api.createComponent()
    outer.appendChild(first.createInstance())
    const nested = outer.createInstance().children[0]
    nested.opacity = 0.5
    nested.mainComponent = second
    expect([nested.mainComponent?.id, nested.opacity, nested.width]).toEqual([second.id, 1, 100])
  })

  test('refuses a component the instance sits in, and changes nothing', () => {
    const { first, second } = components()
    const instance = second.createInstance()
    first.appendChild(instance)
    instance.opacity = 0.5
    expect(() => {
      instance.mainComponent = first
    }).toThrow('in set_mainComponent: Cannot change main component, change would create a cycle')
    expect(() => instance.swapComponent(first)).toThrow(
      'in swapComponent: Cannot swap main component, change would create a cycle'
    )
    expect([instance.mainComponent?.id, instance.opacity, instance.width]).toEqual([
      second.id,
      0.5,
      50
    ])
  })

  test('refuses anything but a component', () => {
    const { api, first } = components()
    const instance = first.createInstance()
    expect(() => {
      Reflect.set(instance, 'mainComponent', api.createFrame())
    }).toThrow('Cannot change main component to node that is not a component')
    expect(() => {
      instance.mainComponent = null
    }).toThrow('in set_mainComponent: Expected node, got null')
  })
})

describe('component keys', () => {
  test('a component has a stable key that preferred values take', () => {
    const { api, first, second } = components()
    expect(first.key).toMatch(/^[0-9a-f]{40}$/)
    expect([first.key === second.key, first.remote]).toEqual([false, false])
    expect('key' in api.createFrame()).toBe(false)
    const host = api.createComponent()
    const name = host.addComponentProperty('Icon', 'INSTANCE_SWAP', first.id, {
      preferredValues: [{ type: 'COMPONENT', key: second.key }]
    })
    expect(host.componentPropertyDefinitions[name].preferredValues).toEqual([
      { type: 'COMPONENT', key: second.key }
    ])
  })
})
