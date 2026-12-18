import * as v from 'valibot'
import { shallowRef } from 'vue'

import { parseColor } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { followDesktopValue } from '@/app/tauri/follow'
import { IS_TAURI } from '@/constants'

/**
 * Whether Settings offers the desktop's accent. The desktop app reads it from the system
 * (`desktop/src/system/accent.rs`); a browser does not tell a page the system's accent.
 */
export const SYSTEM_ACCENT_AVAILABLE = IS_TAURI

/**
 * The desktop's accent color, or `null` where the desktop sets none, such as an older Linux
 * desktop, and until it has been read.
 */
export const systemAccentColor = shallowRef<Color | null>(null)

const accentColorSchema = v.nullable(v.pipe(v.string(), v.hexColor()))

if (SYSTEM_ACCENT_AVAILABLE) {
  followDesktopValue('system_accent_color', 'system-accent-color', accentColorSchema, (hex) => {
    systemAccentColor.value = hex === null ? null : parseColor(hex)
  }).catch((error: unknown) => {
    console.warn('[Accent] Failed to read the system accent color', error)
  })
}
