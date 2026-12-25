import { expect, test } from 'bun:test'

import { declaredProps } from '#code-components/frame/adapter'
import { componentKey, configuredDefaults, configuredProps } from '#code-components/host/config'
import { componentsConfigSchema } from '#code-components/schema'
import * as v from 'valibot'

const config = v.parse(componentsConfigSchema, {
  '/src/ui/card.tsx#CardTitle': {
    props: {
      title: { type: 'string', default: 'Create project', required: true },
      size: { options: ['sm', 'lg'] }
    }
  }
})
const cardTitle = config[componentKey('/src/ui/card.tsx', 'CardTitle')]

test('a project lists a component by its module, and by the name the module exports it by', () => {
  expect(componentKey('/src/Card.vue')).toBe('/src/Card.vue')
  expect(componentKey('/src/ui/card.tsx', 'CardTitle')).toBe('/src/ui/card.tsx#CardTitle')
})

test('the props a project lists are declared as a component declares its own', () => {
  expect(configuredProps(cardTitle)).toEqual([
    { name: 'title', types: ['String'], required: true, default: 'Create project' },
    { name: 'size', types: [], required: false, options: ['sm', 'lg'] }
  ])
  expect(configuredProps(undefined)).toEqual([])
})

test('a component renders with the default its project gives a prop, and with nothing for the rest', () => {
  expect(configuredDefaults(cardTitle)).toEqual({ title: 'Create project' })
})

test("what is known of a prop goes over what its framework reads, in the framework's order", () => {
  const read = [
    { name: 'size', types: ['String'], required: false },
    { name: 'title', types: ['String'], required: false }
  ]

  expect(declaredProps(read, configuredProps(cardTitle))).toEqual([
    { name: 'size', types: [], required: false, options: ['sm', 'lg'] },
    { name: 'title', types: ['String'], required: true, default: 'Create project' }
  ])
  expect(declaredProps([], [{ name: 'tone', types: [], required: false }])).toEqual([
    { name: 'tone', types: [], required: false }
  ])
})

test('a config that names a kind of value the editor does not edit is not read', () => {
  const read = v.safeParse(componentsConfigSchema, {
    '/src/Card.vue': { props: { at: { type: 'date' } } }
  })

  expect(read.success).toBe(false)
})
