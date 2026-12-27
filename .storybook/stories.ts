/**
 * What stories share: a model that follows its arg, and the parts of a story for a control drawn
 * off and on, as the checkbox and the switch are, which OpenPencil's own UI kit draws as a set
 * (`parameters.openpencil`, `tools/generate/kits`).
 */
import { expect, userEvent, within } from 'storybook/test'
import { ref, watch, type Ref } from 'vue'

/**
 * A model that starts as the story's arg and takes the arg again when Controls change it, so the
 * story follows Controls while the control it renders still changes it in between.
 */
export function useArgModel<T>(arg: () => T): Ref<T> {
  const model = ref(arg()) as Ref<T>
  watch(arg, (value) => (model.value = value))
  return model
}

/** The args of a control drawn off and on. */
export interface CheckedArgs {
  checked: boolean
  disabled: boolean
}

/**
 * The kit set of a control off and on, in every state, which behaves as the Reka UI control
 * `reka`.
 */
export const checkedKitSet = (reka: string) => ({
  openpencil: {
    variants: { checked: 'Checked' },
    states: true,
    behaviour: {
      values: { value: { property: 'Checked', on: 'On', off: 'Off' } },
      states: 'State'
    },
    reka,
    cell: { width: 96, height: 40 }
  }
})

/** A play function that turns the control with `role` and `name` on. */
export const turnsOn =
  (role: 'checkbox' | 'switch', name: string) =>
  async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const control = within(canvasElement).getByRole(role, { name })
    await userEvent.click(control)
    await expect(control).toBeChecked()
  }
