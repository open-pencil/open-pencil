/** Marks the element that draws a layer's blended drop shadow; its presence is the mark. */
export const SHADOW_CARRIER_ATTRIBUTE = 'data-open-pencil-shadow'

interface CarrierCandidate {
  type: string
  attrs?: Readonly<Record<string, string>>
  children?: readonly unknown[]
}

export function isShadowCarrier(node: CarrierCandidate): boolean {
  return (
    node.type === 'element' &&
    node.attrs !== undefined &&
    Object.hasOwn(node.attrs, SHADOW_CARRIER_ATTRIBUTE) &&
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
