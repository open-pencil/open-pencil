export function inputValue(e: Event): string {
  return e.target instanceof HTMLInputElement ? e.target.value : ''
}

/** Shows `value` in the field an event came from, in place of typed text that was not taken. */
export function resetInputValue(e: Event, value: string): void {
  if (e.target instanceof HTMLInputElement) e.target.value = value
}

export function inputChecked(e: Event): boolean {
  return e.target instanceof HTMLInputElement ? e.target.checked : false
}

export function inputNumberValue(e: Event): number {
  return +inputValue(e)
}

export function blurTarget(e: Event) {
  if (e.target instanceof HTMLElement) e.target.blur()
}

export function selectTarget(e: Event) {
  if (e.target instanceof HTMLInputElement) e.target.select()
}
