import { expect, mock, test } from 'bun:test'

import { createTypedProps } from '#code-components/host/typed-props'

import type { CodeComponentProp } from '@open-pencil/scene-graph/code-components'
import { createDeferred } from '@open-pencil/std/async'

const LABEL: CodeComponentProp[] = [{ name: 'label', types: ['String'], required: true }]

test('props answered after a mount went on without them have it drawn again, once', async () => {
  const answer = createDeferred<CodeComponentProp[] | undefined>()
  const drawnAgain = createDeferred<undefined>()
  const onLate = mock(() => drawnAgain.resolve(undefined))
  const typedProps = createTypedProps(() => answer.promise, onLate, 1)

  expect(await typedProps({ module: '/src/Button.tsx' })).toEqual([])
  expect(onLate).not.toHaveBeenCalled()

  answer.resolve(LABEL)
  await drawnAgain.promise
  expect(await typedProps({ module: '/src/Button.tsx' })).toEqual(LABEL)
  expect(onLate).toHaveBeenCalledTimes(1)
})

test('a server that does not say leaves what it said last, by the name of the export', async () => {
  let says: CodeComponentProp[] | undefined = LABEL
  const onLate = mock(() => undefined)
  const typedProps = createTypedProps(async () => says, onLate)

  expect(await typedProps({ module: '/src/ui.tsx', export: 'Button' })).toEqual(LABEL)
  says = undefined
  expect(await typedProps({ module: '/src/ui.tsx', export: 'Button' })).toEqual(LABEL)
  expect(await typedProps({ module: '/src/ui.tsx', export: 'Card' })).toEqual([])
  says = []
  expect(await typedProps({ module: '/src/ui.tsx', export: 'Button' })).toEqual([])
  expect(onLate).not.toHaveBeenCalled()
})
