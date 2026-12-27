import { expect, test } from 'bun:test'

import { exportedNames, namesComponent } from '#code-components/vite/exports'
import { parseAst } from 'vite'

const names = (code: string) => exportedNames(parseAst(code))

test('a module exports what it declares, lists, and gives by default', () => {
  expect(
    names(`
      export function Button() {}
      export const Badge = () => null, badgeVariants = {}
      export class Panel {}
      function Card() {}
      function CardHeader() {}
      export { Card, CardHeader as Header }
      export { Avatar } from './avatar'
      export default function Page() {}
    `)
  ).toEqual(['Button', 'Badge', 'badgeVariants', 'Panel', 'Card', 'Header', 'Avatar', 'default'])
})

test('a module exports each name a pattern takes out of an object or array', () => {
  expect(
    names(`
      export const { Card, header: CardHeader, parts: { Footer }, ...Rest } = make()
      export const [First, , Third = fallback, ...Others] = list()
    `)
  ).toEqual(['Card', 'CardHeader', 'Footer', 'Rest', 'First', 'Third', 'Others'])
})

test('a default named in a list is the default, and a module exported whole names nothing', () => {
  expect(names(`const Card = () => null; export { Card as default }`)).toEqual(['default'])
  expect(names(`export * from './card'`)).toEqual([])
  expect(names(`const local = 1`)).toEqual([])
})

test('a component is a default export or an export named with a capital', () => {
  expect(
    ['default', 'Card', 'Élan', 'buttonVariants', 'useSidebar', '_Card'].filter(namesComponent)
  ).toEqual(['default', 'Card', 'Élan'])
})
