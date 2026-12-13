/** @jsxImportSource react */
/**
 * shadcn/ui's overlays as their stories draw them: the component around its trigger, which is the
 * control, and the content placed where it shows, beside the trigger and outside the component,
 * as a page shows it once open. A dialog or sheet is drawn without the backdrop that dims the
 * page around it.
 */
import type { KitComponentProps } from '#kits/kit'
import type { ComponentType, ReactElement, ReactNode } from 'react'

/** Where the content shows: below the trigger, or above it for a tooltip. */
export const BELOW = 'absolute left-0 top-full mt-2'
export const ABOVE = 'absolute left-0 bottom-full mb-2'

type Part = ComponentType<KitComponentProps>

/** An overlay's open value, bound to its Open variants. */
export const OPEN = { property: 'Open', on: 'On', off: 'Off' }

export interface OverlayProps {
  Root: Part
  Trigger: Part
  /** What the trigger draws, which the trigger part holds. */
  trigger: ReactNode
  /** Whether the trigger draws itself around `trigger`, as a select's does, rather than a frame. */
  ownTrigger?: boolean
  /** The content, drawn open or kept, hidden, placed where it shows by the classes it is given. */
  content: (place: string) => ReactElement
  place?: string
  open: boolean
  disabled?: boolean
}

/**
 * One variant of an overlay. Radix's roots render no element, so the element around them is the
 * control the story's marks go on.
 */
export function Overlay({
  Root,
  Trigger,
  trigger,
  ownTrigger,
  content,
  place = BELOW,
  open,
  disabled
}: OverlayProps) {
  return (
    <div className="relative inline-flex">
      {/* A disabled root disables its trigger, as a select's does. */}
      <Root open={open} disabled={disabled}>
        {ownTrigger ? (
          <Trigger>{trigger}</Trigger>
        ) : (
          <Trigger asChild>
            <div className="inline-flex">{trigger}</div>
          </Trigger>
        )}
        {content(place)}
      </Root>
    </div>
  )
}

/** The kit set of an overlay drawn closed and open, in columns, as the Reka element `namespace`. */
export const overlaySet = (
  namespace: string,
  cell: { width: number; height: number },
  align: 'start' | 'center' = 'start'
) => ({
  openpencil: {
    variants: { open: 'Open' },
    columns: 'open',
    behaviour: { values: { open: OPEN } },
    element: `${namespace}.Root`,
    reka: namespace,
    cell,
    align
  }
})
