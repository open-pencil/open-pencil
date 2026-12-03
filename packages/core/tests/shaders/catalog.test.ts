import { describe, expect, test } from 'bun:test'

import { loadShaderCatalog, SHADER_ORIGINS } from '#core/shaders'

const component = async (name: string) => {
  const found = (await loadShaderCatalog()).find((definition) => definition.name === name)
  if (!found) throw new Error(`No ${name} in the catalog`)
  return found
}
const prop = async (name: string, key: string) =>
  (await component(name)).props.find((item) => item.key === key)

describe('shader catalog', () => {
  test('describes each component with controls for its props', async () => {
    expect((await loadShaderCatalog()).length).toBeGreaterThan(100)
    expect(await prop('Aurora', 'colorA')).toMatchObject({
      kind: 'color',
      label: 'Color A',
      default: '#a533f8'
    })
    expect(await prop('Aurora', 'curtainCount')).toMatchObject({
      kind: 'range',
      min: 1,
      max: 4,
      step: 1
    })
    expect(await prop('Aurora', 'center')).toMatchObject({ kind: 'position' })
  })

  test('a gradient-stops prop is edited as stops, others the library leaves to the JSON', async () => {
    expect(await prop('MeshGradient', 'stops')).toMatchObject({ kind: 'stops' })
    expect(await prop('Glass', 'shape')).toMatchObject({ kind: 'other' })
  })

  test('an origin is chosen from the nine anchors a shape is measured from', async () => {
    const origin = await prop('Circle', 'origin')
    expect(origin).toMatchObject({ kind: 'select', default: 'center' })
    expect(origin?.kind === 'select' && origin.options.map((option) => option.value)).toEqual([
      ...SHADER_ORIGINS
    ])
    expect(origin?.kind === 'select' && origin.options[0]?.label).toBe('Top left')
  })

  test('a list prop names what each of its items holds', async () => {
    expect(await prop('Irradiance', 'lights')).toMatchObject({
      kind: 'list',
      item: { position: 'position', color: 'color', intensity: 'number' }
    })
  })

  test('a component names the props its box is placed, sized, and turned by', async () => {
    expect((await component('Star')).bindings).toMatchObject({
      x: { prop: 'center', as: 'position-x' },
      y: { prop: 'center', as: 'position-y' },
      rotation: { as: 'degrees' }
    })
    expect((await component('Aurora')).bindings).toEqual({})
  })
})
