import { inject, provide, type Component, type InjectionKey } from 'vue'

import type { CodeComponent, CodeSlotBox } from '@open-pencil/scene-graph/code-components'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** Where a live component shows its slot layers now, by layer ID; one left out is not shown. */
export type CodeSlotPlaces = ReadonlyMap<string, Vector>

/** What a code component's live view is given. It fills the layer's box, under its slot layers. */
export interface CodeComponentViewProps {
  component: CodeComponent
  /** The layers that are its slot content, which the island draws over the view. */
  slots: readonly CodeSlotBox[]
  /**
   * Called when the component moves, shows or hides its slot content, and with nothing once the
   * view no longer says where that is, which leaves the layers where they were last rendered.
   */
  onSlotsPlaced?: (places: CodeSlotPlaces | undefined) => void
}

const CODE_COMPONENT_VIEW_KEY: InjectionKey<Component<CodeComponentViewProps>> =
  Symbol('code-component-view')

/**
 * Gives the islands below a component that runs a code component live, as a host that can run
 * its code does. Without one an island shows the layers the component last rendered.
 */
export function provideCodeComponentView(view: Component<CodeComponentViewProps>): void {
  provide(CODE_COMPONENT_VIEW_KEY, view)
}

/** The component that runs a code component live here, or undefined where nothing runs one. */
export function useCodeComponentView(): Component<CodeComponentViewProps> | undefined {
  return inject(CODE_COMPONENT_VIEW_KEY, undefined)
}
