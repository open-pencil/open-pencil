export const SHADOW_CARRIER_ATTRIBUTE = 'data-open-pencil-shadow'

export const SHADOW_CARRIER_KIND = 'drop'

interface CarrierCandidate {
  type: string
  attrs?: Readonly<Record<string, string>>
  children?: readonly unknown[]
}

export function isShadowCarrier(node: CarrierCandidate): boolean {
  return (
    node.type === 'element' &&
    node.attrs?.[SHADOW_CARRIER_ATTRIBUTE] === SHADOW_CARRIER_KIND &&
    node.children?.length === 0
  )
}

export function shadowCarriersOf<Child extends CarrierCandidate>(element: {
  children: readonly Child[]
}): Extract<Child, { type: 'element' }>[] {
  return element.children.filter((child): child is Extract<Child, { type: 'element' }> =>
    isShadowCarrier(child)
  )
}
