import * as v from 'valibot'
import { useForm } from 'vee-validate'
import { computed, type Ref } from 'vue'

import { requiredSetting, type SettingsValidationMessages } from '@/app/settings/validation/schema'
import { validateAfterFirstError } from '@/app/settings/validation/use'

import { THEME_NAME_MAX_LENGTH } from '../schema'

/** The theme editor's name, checked as settings will read it back: present and short enough. */
export function useThemeNameForm(messages: Readonly<Ref<SettingsValidationMessages>>) {
  const schema = computed(() =>
    v.object({
      name: v.pipe(
        requiredSetting(messages.value.requiredField),
        v.maxLength(THEME_NAME_MAX_LENGTH)
      )
    })
  )
  const form = useForm({ initialValues: { name: '' }, validationSchema: schema })
  const [name] = form.defineField('name', validateAfterFirstError)

  return {
    name,
    error: computed(() => form.errors.value.name),
    blur: () => form.validateField('name'),
    reset: (value: string) => form.resetForm({ values: { name: value } }),
    handleSubmit: form.handleSubmit
  }
}
