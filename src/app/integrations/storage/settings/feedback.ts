import * as v from 'valibot'
import { computed, type Ref } from 'vue'

import {
  requiredSetting,
  requiredSettingsURL,
  validSettingsURL,
  type SettingsValidationMessages
} from '@/app/settings/validation/schema'
import { useSettingsFeedback } from '@/app/settings/validation/use'

import type { StoragePreferenceField } from '../types'
import type { useStorageSettings } from './use'

function preferenceSchema(field: StoragePreferenceField, messages: SettingsValidationMessages) {
  if (field.kind !== 'url')
    return field.required ? requiredSetting(messages.requiredField) : v.string()
  if (field.required) return requiredSettingsURL(messages)
  return v.pipe(
    v.string(),
    v.check((value) => !value.trim() || validSettingsURL(value), messages.invalidURL)
  )
}

export function useStorageSettingsFeedback(
  connection: ReturnType<typeof useStorageSettings>,
  credentials: Readonly<Ref<Record<string, string>>>,
  messages: Readonly<Ref<SettingsValidationMessages>>
) {
  const values = computed(() => ({
    ...Object.fromEntries(
      connection.provider.value.preferenceFields.map((field) => [
        field.id,
        connection.preferenceDrafts.value[field.id] ?? ''
      ])
    ),
    ...Object.fromEntries(
      connection.provider.value.credentialFields.map((field) => [
        `credential:${field.id}`,
        Boolean(
          credentials.value[field.id]?.trim() ||
          connection.credentialStatuses.value[field.id] === 'configured'
        )
      ])
    )
  }))
  return useSettingsFeedback(values, (intent) =>
    v.object({
      ...Object.fromEntries(
        connection.provider.value.preferenceFields.map((field) => [
          field.id,
          preferenceSchema(field, messages.value)
        ])
      ),
      ...Object.fromEntries(
        connection.provider.value.credentialFields.map((field) => [
          `credential:${field.id}`,
          intent === 'test' && field.required
            ? v.pipe(
                v.boolean(),
                v.check((value: boolean) => value, messages.value.requiredField)
              )
            : v.boolean()
        ])
      )
    })
  )
}
