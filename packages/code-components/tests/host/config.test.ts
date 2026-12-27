import { expect, test } from 'bun:test'

import { declaredProps } from '#code-components/frame/adapter'
import { configuredDefaults, configuredProps } from '#code-components/host/config'
import { componentsConfigSchema } from '#code-components/schema'
import * as v from 'valibot'

import { codeModuleExportKey } from '@open-pencil/scene-graph/code-components'

const config = v.parse(componentsConfigSchema, {
  '/src/ui/card.tsx#CardTitle': {
    props: {
      title: { type: 'string', default: 'Create project', required: true },
      size: { options: ['sm', 'lg'] }
    }
  }
})
const cardTitle = config[codeModuleExportKey({ module: '/src/ui/card.tsx', export: 'CardTitle' })]

test('a project lists a component by its module, and by the name the module exports it by', () => {
  expect(codeModuleExportKey({ module: '/src/Card.vue' })).toBe('/src/Card.vue')
  expect(codeModuleExportKey({ module: '/src/ui/card.tsx', export: 'CardTitle' })).toBe(
    '/src/ui/card.tsx#CardTitle'
  )
})

test('the props a project lists are declared as a component declares its own', () => {
  expect(configuredProps(cardTitle)).toEqual([
    { name: 'title', default: 'Create project', types: ['String'], required: true },
    { name: 'size', options: ['sm', 'lg'] }
  ])
  expect(configuredProps(undefined)).toEqual([])
})

test('a component renders with the default its project gives a prop, and with nothing for the rest', () => {
  expect(configuredDefaults(cardTitle)).toEqual({ title: 'Create project' })
})

test("what is known of a prop goes over what its framework reads, in the framework's order", () => {
  const read = [
    { name: 'size', types: ['String'], required: true },
    { name: 'title', types: ['String'], required: false }
  ]

  expect(declaredProps(read, configuredProps(cardTitle))).toEqual([
    { name: 'size', types: ['String'], required: true, options: ['sm', 'lg'] },
    { name: 'title', types: ['String'], required: true, default: 'Create project' }
  ])
  expect(declaredProps([], [{ name: 'tone' }])).toEqual([
    { name: 'tone', types: [], required: false }
  ])
})

test('a default no document can keep is rendered with and not listed', () => {
  const onPress = () => undefined
  const pressed = v.parse(componentsConfigSchema, {
    '/src/Button.tsx': { props: { onPress: { default: onPress, required: true } } }
  })['/src/Button.tsx']

  // It has something to render with, so placing the component makes up no value for it.
  expect(configuredProps(pressed)).toEqual([{ name: 'onPress', required: false }])
  expect(configuredDefaults(pressed)).toEqual({ onPress })
  // The default the component declares is not the one it renders with.
  const declared = { name: 'onPress', types: ['Object'], required: true, default: { old: true } }
  expect(declaredProps([declared], configuredProps(pressed))).toEqual([
    { name: 'onPress', types: ['Object'], required: false }
  ])
})

test('a config that names a kind of value the editor does not edit is not read', () => {
  const read = v.safeParse(componentsConfigSchema, {
    '/src/Card.vue': { props: { at: { type: 'date' } } }
  })

  expect(read.success).toBe(false)
})
