import * as v from 'valibot'
import { shallowRef, watch, type WatchHandle } from 'vue'

import { followDesktopValue } from '@/app/tauri/follow'
import { IS_TAURI } from '@/constants'

/** How short of memory the system says it is; a browser tells a page nothing, so it stays normal. */
export type MemoryPressure = 'normal' | 'warning' | 'critical'

const memoryPressureSchema = v.nullable(v.picklist(['normal', 'warning', 'critical']))

/** The system's memory pressure, as the desktop app reads it (`desktop/src/system/memory.rs`). */
export const memoryPressure = shallowRef<MemoryPressure>('normal')

/** Follows the desktop's memory pressure; the browser has no such signal and stays normal. */
export function followMemoryPressure(): void {
  if (!IS_TAURI) return
  followDesktopValue('memory_pressure', 'memory-pressure', memoryPressureSchema, (level) => {
    memoryPressure.value = level ?? 'normal'
  }).catch((error: unknown) => {
    console.warn('[Memory] Failed to follow memory pressure', error)
  })
}

/** Runs `release` each time memory gets shorter, so what can be rebuilt is given back. */
export function whenMemoryShort(
  release: (level: Exclude<MemoryPressure, 'normal'>) => void
): WatchHandle {
  return watch(memoryPressure, (level, before) => {
    if (level === 'normal') return
    if (before === 'critical' && level === 'warning') return
    release(level)
  })
}
