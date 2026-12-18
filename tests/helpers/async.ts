/** Lets pending promises, and Vue's watchers they wake, run to their end, without any timer. */
export async function settle(): Promise<void> {
  for (let step = 0; step < 20; step++) await Promise.resolve()
}
