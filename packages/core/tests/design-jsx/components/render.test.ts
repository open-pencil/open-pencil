import { describe, expect, test } from 'bun:test'

import { renderJSX } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

describe('component rendering', () => {
  test('rejects a variant value the set does not have', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      '<ComponentSet name="Button"><Component name="State=On" /><Component name="State=Off" /></ComponentSet>'
    )
    await expect(renderJSX(graph, '<Instance of="Button" State="Nope" />')).rejects.toThrow(
      'Button has no variant State=Nope'
    )
  })

  test('takes a variant prop set to undefined as no choice', async () => {
    const graph = new SceneGraph()
    const [set] = await renderJSX(
      graph,
      '<ComponentSet name="Button"><Component name="State=On" /><Component name="State=Off" /></ComponentSet>'
    )
    const [instance] = await renderJSX(graph, '<Instance of="Button" State={undefined} />')
    expect(getNodeOrThrow(graph, instance.id).componentId).toBe(graph.getChildren(set.id)[0]?.id)
  })

  test('runs renders into one graph one after another, so a failure undoes only its own', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const [failed, rendered] = await Promise.allSettled([
      renderJSX(graph, '<><Frame name="A" /><Instance of="Missing" /></>'),
      renderJSX(graph, '<Frame name="B" />')
    ])
    expect(failed?.status).toBe('rejected')
    expect(rendered?.status).toBe('fulfilled')
    expect(graph.getChildren(page.id).map((node) => node.name)).toEqual(['B'])
  })

  test('keeps a layer added to the parent while a failed render was in flight', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    // An editor adds a layer once the render has drawn its first one.
    const unsubscribe = graph.onNodeEvents({
      created: (node) => {
        if (node.name === 'A') graph.createNode('FRAME', page.id, { name: 'Editor' })
      }
    })
    await expect(
      renderJSX(graph, '<><Frame name="A" /><Instance of="Missing" /></>')
    ).rejects.toThrow('component not found')
    unsubscribe()
    expect(graph.getChildren(page.id).map((node) => node.name)).toEqual(['Editor'])
  })

  test('undoes a render whose steps after drawing fail', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    await expect(
      renderJSX(graph, '<Frame name="X" />', {
        onNode: () => {
          throw new Error('boom')
        }
      })
    ).rejects.toThrow('boom')
    expect(graph.getChildren(page.id)).toEqual([])
  })

  test('keeps the variables a failed render defined, which rendering again reuses', async () => {
    const graph = new SceneGraph()
    const jsx = (end: string) => `const theme = defineVars('Theme', { Accent: '#FF0000' })
      return <><Frame bg={theme.Accent} />${end}</>`
    await expect(renderJSX(graph, jsx('<Instance of="Missing" />'))).rejects.toThrow(
      'component not found'
    )
    const kept = [...graph.variables.keys()]
    await renderJSX(graph, jsx(''))
    expect([...graph.variableCollections.values()].map((item) => item.name)).toEqual(['Theme'])
    expect([...graph.variables.values()].map((item) => item.name)).toEqual(['Accent'])
    expect([...graph.variables.keys()]).toEqual(kept)
  })

  test('removes an instance a Reka root draws when a later root fails', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    await renderJSX(
      graph,
      `<Switch.Root name="Toggle" modelValue="State">
        <Component name="State=Off" w={44} h={24} /><Component name="State=On" w={44} h={24} />
      </Switch.Root>`
    )
    await expect(
      renderJSX(graph, '<><Switch.Root of="Toggle" /><Instance of="Missing" /></>')
    ).rejects.toThrow('component not found')
    expect(graph.getChildren(page.id).map((node) => node.name)).toEqual(['Toggle'])
  })

  test('unbinds the layers another hand binds to a property a failed render added', async () => {
    const graph = new SceneGraph()
    const [card] = await renderJSX(
      graph,
      '<Component name="Card"><Text name="Title" /></Component>'
    )
    const title = graph.getChildren(card.id)[0]
    const unsubscribe = graph.onNodeEvents({
      created: (node) => {
        if (node.name !== 'Copy' || !title) return
        const [label] = getNodeOrThrow(graph, card.id).componentPropertyDefinitions
        graph.updateNode(title.id, {
          componentPropertyReferences: [{ propertyId: label?.id ?? '', field: 'TEXT' }]
        })
      }
    })
    await expect(
      renderJSX(
        graph,
        `<><Text name="Copy" text={property('Label', 'Hi')} /><Instance of="Missing" /></>`,
        { parentId: card.id }
      )
    ).rejects.toThrow('component not found')
    unsubscribe()
    expect(getNodeOrThrow(graph, card.id).componentPropertyDefinitions).toEqual([])
    expect(getNodeOrThrow(graph, title?.id ?? '').componentPropertyReferences).toEqual([])
  })

  test('removes a layer that draws itself when binding its variable fails', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    await expect(
      renderJSX(
        graph,
        `const theme = defineVars('Theme', { Size: 4 })
        return <Sticky bg={theme.Size}>Hi</Sticky>`
      )
    ).rejects.toThrow('Cannot bind FLOAT variable')
    expect(graph.getChildren(page.id)).toEqual([])
  })

  test('keeps a property another hand adds to the component a failed render renders into', async () => {
    const graph = new SceneGraph()
    const [, card] = await renderJSX(
      graph,
      '<><Component name="Tile" w={4} h={4} /><Component name="Card" /></>'
    )
    const unsubscribe = graph.onNodeEvents({
      created: (node) => {
        if (node.name !== 'Copy') return
        const owner = getNodeOrThrow(graph, card.id)
        graph.updateNode(card.id, {
          componentPropertyDefinitions: [
            ...owner.componentPropertyDefinitions,
            { id: 'editor', name: 'Editor', type: 'TEXT', defaultValue: '' }
          ]
        })
      }
    })
    await expect(
      renderJSX(
        graph,
        `<><Text name="Copy" text={property('Label', 'Hi')} /><Instance of="Missing" /></>`,
        { parentId: card.id }
      )
    ).rejects.toThrow('component not found')
    unsubscribe()
    expect(
      getNodeOrThrow(graph, card.id).componentPropertyDefinitions.map((item) => item.name)
    ).toEqual(['Editor'])
  })

  test('rejects an instance that would put its component inside itself', async () => {
    const graph = new SceneGraph()
    await expect(
      renderJSX(graph, '<Component name="Loop"><Instance of="Loop" /></Component>')
    ).rejects.toThrow('would put the component inside itself')
    expect(graph.getChildren(graph.getPages()[0].id)).toEqual([])
  })

  test('undoes the properties a failed render added to the component it renders into', async () => {
    const graph = new SceneGraph()
    const [card] = await renderJSX(
      graph,
      '<><Component name="Tile" w={4} h={4} /><Component name="Card" /></>'
    ).then((results) => results.slice(1))
    await expect(
      renderJSX(
        graph,
        `<Instance of="Tile" visible={property('Shown', true)} properties={{ Missing: 'x' }} />`,
        { parentId: card.id }
      )
    ).rejects.toThrow('Unknown component property: Missing')
    expect(getNodeOrThrow(graph, card.id).componentPropertyDefinitions).toEqual([])
    await renderJSX(graph, `<Frame visible={property('Shown', false)} />`, { parentId: card.id })
    expect(getNodeOrThrow(graph, card.id).componentPropertyDefinitions).toHaveLength(1)
  })

  test('rejects a variant property named like another property of the set', async () => {
    const graph = new SceneGraph()
    await expect(
      renderJSX(
        graph,
        `<ComponentSet name="Badge"><Component name="State=On"><Text text={property('State', 'x')} /></Component></ComponentSet>`
      )
    ).rejects.toThrow('Variant property State of Badge has the name of its TEXT property')
  })

  test('keeps a layer prop its meaning when a variant property shares its name', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      '<ComponentSet name="Eye"><Component name="visible=true" w={4} h={4} /><Component name="visible=false" w={8} h={8} /></ComponentSet>'
    )
    // `visible` hides the instance; it does not pick the visible=false variant.
    const [hidden] = await renderJSX(graph, '<Instance of="Eye" visible={false} />')
    expect(getNodeOrThrow(graph, hidden.id).visible).toBe(false)
    expect(getNodeOrThrow(graph, hidden.id).width).toBe(4)
    expect(hidden.warnings).toEqual([
      'Prop "visible" on <instance> is a layer prop and does not select a variant of Eye; select it with of="visible=false".'
    ])
    const [chosen] = await renderJSX(graph, '<Instance of="visible=false" />')
    expect(getNodeOrThrow(graph, chosen.id).width).toBe(8)
    expect(chosen.warnings).toBeUndefined()
    // Naming the variant itself lets `visible` hide it without ambiguity.
    const [explicitHidden] = await renderJSX(
      graph,
      '<Instance of="visible=true" visible={false} />'
    )
    expect(getNodeOrThrow(graph, explicitHidden.id).visible).toBe(false)
    expect(explicitHidden.warnings).toBeUndefined()
    // Binding `visible` to a parent component property is not a variant choice.
    const [bound] = await renderJSX(
      graph,
      `<Component name="Wrapper"><Instance of="Eye" visible={property('Shown', false)} /></Component>`
    )
    expect(bound.warnings).toBeUndefined()
  })

  test('selects variants named like non-instance props such as size and step, and warns on case mismatch', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      `<Frame name="Lib" flex="row" gap={10}>
        <ComponentSet name="Pill">
          <Component name="size=sm" w={80} h={32} bg="#3366FF" />
          <Component name="size=lg" w={160} h={48} bg="#FF3366" />
        </ComponentSet>
        <ComponentSet name="Stepper">
          <Component name="step=1" w={40} h={40} bg="#00AA00" />
          <Component name="step=3" w={120} h={40} bg="#AA0000" />
        </ComponentSet>
        <ComponentSet name="Button">
          <Component name="Size=sm" w={80} h={32} />
          <Component name="Size=lg" w={160} h={48} />
        </ComponentSet>
      </Frame>`
    )

    const [pill] = await renderJSX(graph, '<Instance of="Pill" size="lg" />')
    expect(getNodeOrThrow(graph, pill.id).width).toBe(160)
    expect(pill.warnings).toBeUndefined()
    const pillJSX = sceneNodeToJSX(pill.id, graph)
    expect(pillJSX).toContain('of="Pill" size="lg"')
    const [pillCopy] = await renderJSX(graph, pillJSX)
    expect(getNodeOrThrow(graph, pillCopy.id).width).toBe(160)

    const [stepper] = await renderJSX(graph, '<Instance of="Stepper" step="3" />')
    expect(getNodeOrThrow(graph, stepper.id).width).toBe(120)
    expect(stepper.warnings).toBeUndefined()
    const stepperJSX = sceneNodeToJSX(stepper.id, graph)
    expect(stepperJSX).toContain('of="Stepper" step="3"')

    await expect(renderJSX(graph, '<Instance of="Pill" size="xl" />')).rejects.toThrow(
      'Pill has no variant size=xl'
    )

    const [wrongCase] = await renderJSX(graph, '<Instance of="Button" size="lg" />')
    expect(getNodeOrThrow(graph, wrongCase.id).width).toBe(80)
    expect(wrongCase.warnings).toEqual(['Unsupported prop "size" on <instance> is ignored.'])
  })

  test('assigns component properties named like text or artwork props without layer warnings', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      `<ComponentSet name="Chip">
        <Component name="textAlign=narrow" w={80} h={32}>
          <Text name="Title" text={property('label', 'Default')} />
        </Component>
        <Component name="textAlign=wide" w={160} h={32}>
          <Text name="Title" text={property('label', 'Default')} />
        </Component>
      </ComponentSet>`
    )
    const [chip] = await renderJSX(graph, '<Instance of="Chip" textAlign="wide" label={42} />')
    expect(chip.warnings).toBeUndefined()
    expect(getNodeOrThrow(graph, chip.id).width).toBe(160)
    expect(graph.getChildren(chip.id)[0]?.text).toBe('42')
    const exported = sceneNodeToJSX(chip.id, graph)
    expect(exported).toContain('of="Chip" textAlign="wide" label="42"')
  })

  test('warns when a layer prop has the name of a component property', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      `<Component name="Badge"><Text name="Dot" visible={property('mask', true)}>•</Text><Text name="Label" text={property('name', 'New')} /></Component>`
    )
    const [layerProp] = await renderJSX(graph, '<Instance of="Badge" name="First" mask={false} />')
    expect(layerProp.warnings).toEqual([
      'Prop "mask" on <instance> is a layer prop and does not set the component property mask; set it with properties={{ mask: … }}.'
    ])
    const [assigned] = await renderJSX(
      graph,
      '<Instance of="Badge" mask={false} properties={{ mask: false }} />'
    )
    expect(assigned.warnings).toBeUndefined()
    expect(graph.getChildren(assigned.id)[0]?.visible).toBe(false)
  })

  test('orders a swap component named through a non-instance prop before the instance', async () => {
    const graph = new SceneGraph()
    const [, instance, , heart] = await renderJSX(
      graph,
      `<>
        <Component name="Star" w={4} h={4} />
        <Instance of="Card" content="Heart" />
        <Component name="Card"><Instance name="Icon" of={property('content', 'Star')} /></Component>
        <Component name="Heart" w={4} h={4} />
      </>`
    )
    expect(instance.warnings).toBeUndefined()
    const icon = graph.getChildren(instance.id).find((child) => child.type === 'INSTANCE')
    expect(icon?.componentId).toBe(heart.id)
  })

  test('suggests the combined variant name when a layer prop collides alongside another variant prop', async () => {
    const graph = new SceneGraph()
    await renderJSX(
      graph,
      `<ComponentSet name="Toggle">
        <Component name="size=sm, visible=true" w={10} h={10} />
        <Component name="size=sm, visible=false" w={20} h={10} />
        <Component name="size=lg, visible=true" w={30} h={10} />
        <Component name="size=lg, visible=false" w={40} h={10} />
      </ComponentSet>`
    )
    const [instance] = await renderJSX(graph, '<Instance of="Toggle" size="lg" visible={false} />')
    expect(getNodeOrThrow(graph, instance.id).width).toBe(30)
    expect(getNodeOrThrow(graph, instance.id).visible).toBe(false)
    expect(instance.warnings).toEqual([
      'Prop "visible" on <instance> is a layer prop and does not select a variant of Toggle; select it with of="size=lg, visible=false".'
    ])
  })

  test('uses the variant ID in collision guidance when another component set shares the variant name', async () => {
    const graph = new SceneGraph()
    const [setA, setB] = await renderJSX(
      graph,
      `<>
        <ComponentSet name="SetA">
          <Component name="visible=hidden" w={10} h={10} />
          <Component name="visible=false" w={20} h={10} />
        </ComponentSet>
        <ComponentSet name="SetB">
          <Component name="visible=hidden" w={30} h={10} />
          <Component name="visible=false" w={40} h={10} />
        </ComponentSet>
      </>`
    )
    const setBVariants = graph.getChildren(setB.id)
    const setBFirst = setBVariants[0]
    const setBFalse = setBVariants[1]
    expect(setA.id).not.toBe(setB.id)
    expect(setBFirst).toBeDefined()
    expect(setBFalse).toBeDefined()

    const [matched] = await renderJSX(graph, '<Instance of="SetB" visible={false} />')
    expect(matched.warnings).toEqual([
      `Prop "visible" on <instance> is a layer prop and does not select a variant of SetB; select it with of="${setBFalse?.id}".`
    ])
    const [followingAdvice] = await renderJSX(graph, `<Instance of="${setBFalse?.id}" />`)
    expect(getNodeOrThrow(graph, followingAdvice.id).width).toBe(40)

    const [fallback] = await renderJSX(graph, '<Instance of="SetB" visible={true} />')
    expect(fallback.warnings).toEqual([
      `Prop "visible" on <instance> is a layer prop and does not select a variant of SetB; select a variant directly, such as of="${setBFirst?.id}".`
    ])
  })

  test('selects variants and warns on case mismatch for Reka group items', async () => {
    const graph = new SceneGraph()
    const [radio] = await renderJSX(
      graph,
      `<RadioGroup.Item name="Radio" modelValue="Checked">
        <Component name="Checked=Off, size=sm" w={16} h={16} />
        <Component name="Checked=On, size=lg" w={24} h={24} />
      </RadioGroup.Item>`
    )
    const [group] = await renderJSX(
      graph,
      `<RadioGroup.Root name="Plan">
        <RadioGroup.Item of="${radio.id}" Checked="On" size="lg" />
        <RadioGroup.Item of="${radio.id}" Size="lg" />
      </RadioGroup.Root>`
    )
    const [items] = graph.getChildren(group.id)
    const chosen = graph
      .getChildren(items?.id ?? '')
      .map((item) => graph.getNode(item.componentId ?? '')?.name)
    expect(chosen).toEqual(['Checked=On, size=lg', 'Checked=Off, size=sm'])
    expect(group.warnings).toEqual(['Unsupported prop "Size" on <RadioGroup.Item> is ignored.'])
  })

  test('orders components inside Reka parts before the elements that name them', async () => {
    const graph = new SceneGraph()
    const [root] = await renderJSX(
      graph,
      `<Tabs.Root name="Tabs">
        <Tabs.Content name="First"><Instance name="Copy" of="Tile" /><Component name="Tile" w={4} h={4} /></Tabs.Content>
        <Tabs.Content name="Second" />
      </Tabs.Root>`
    )
    const panels = [...graph.getAllNodes()].filter(
      (node) => node.name === 'First' || node.name === 'Second'
    )
    expect(panels.map((panel) => panel.visible)).toEqual([true, false])
    const first = panels[0]
    expect(graph.getChildren(first?.id ?? '').map((child) => child.type)).toEqual([
      'INSTANCE',
      'COMPONENT'
    ])
    expect(root.type).toBe('COMPONENT')
  })

  test('orders a component an exposed instance value names before the instance', async () => {
    const graph = new SceneGraph()
    const results = await renderJSX(
      graph,
      `<>
        <Component name="Star" w={4} h={4} />
        <Instance of="Card" Action={{ Icon: 'Arrow' }} />
        <Component name="Button"><Instance name="Icon" of={property('Icon', 'Star')} /></Component>
        <Component name="Card"><Instance name="Action" of="Button" exposed /></Component>
        <Component name="Arrow" w={4} h={4} />
      </>`
    )
    const arrow = results[4]
    const action = graph.getChildren(results[1].id)[0]
    const icon = graph.getChildren(action?.id ?? '')[0]
    expect(icon?.componentId).toBe(arrow.id)
  })

  test('binds and writes back the visibility of an element that draws its own layer', async () => {
    const graph = new SceneGraph()
    const [note] = await renderJSX(
      graph,
      `<Component name="Note"><Sticky visible={property('Shown', true)}>Hi</Sticky></Component>`
    )
    const [definition] = getNodeOrThrow(graph, note.id).componentPropertyDefinitions
    expect(definition).toMatchObject({ name: 'Shown', type: 'BOOLEAN' })
    const sticky = graph.getChildren(note.id)[0]
    expect(sticky?.componentPropertyReferences).toEqual([
      { propertyId: definition?.id, field: 'VISIBLE' }
    ])
    const jsx = sceneNodeToJSX(note.id, graph)
    expect(jsx).toContain('visible={property("Shown", true)}')
    const [copy] = await renderJSX(graph, jsx)
    expect(sceneNodeToJSX(copy.id, graph)).toBe(jsx)
  })
})
