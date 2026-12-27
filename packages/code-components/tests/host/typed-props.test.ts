import { expect, mock, test } from 'bun:test'

import { createTypedProps } from '#code-components/host/typed-props'
import type { ComponentProp } from '#code-components/schema'

import { createDeferred } from '@open-pencil/std/async'

const LABEL: ComponentProp[] = [{ name: 'label', types: ['String'], required: true }]

test('props answered after a mount went on without them have it drawn again, once', async () => {
  const answer = createDeferred<ComponentProp[] | undefined>()
  const drawnAgain = createDeferred<undefined>()
  const onLate = mock(() => drawnAgain.resolve(undefined))
  const typedProps = createTypedProps(() => answer.promise, onLate, 1)

  expect(await typedProps('/src/Button.tsx')).toEqual([])
  expect(onLate).not.toHaveBeenCalled()

  answer.resolve(LABEL)
  await drawnAgain.promise
  expect(await typedProps('/src/Button.tsx')).toEqual(LABEL)
  expect(onLate).toHaveBeenCalledTimes(1)
})

test('a server that does not say leaves what it said last, by the name of the export', async () => {
  let says: ComponentProp[] | undefined = LABEL
  const onLate = mock(() => undefined)
  const typedProps = createTypedProps(async () => says, onLate)

  expect(await typedProps('/src/ui.tsx', 'Button')).toEqual(LABEL)
  says = undefined
  expect(await typedProps('/src/ui.tsx', 'Button')).toEqual(LABEL)
  expect(await typedProps('/src/ui.tsx', 'Card')).toEqual([])
  says = []
  expect(await typedProps('/src/ui.tsx', 'Button')).toEqual([])
  expect(onLate).not.toHaveBeenCalled()
})
