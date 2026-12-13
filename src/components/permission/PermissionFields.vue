<script setup lang="ts">
import { tv } from 'tailwind-variants'

import type { ToolCallField } from '@/app/shell/permission/tool-call'
import permissionStyles from '@/theme/permission'

/** A call's input as the person is asked about it: each field's name, then its value. */
const { fields } = defineProps<{ fields: ToolCallField[] }>()

const ui = tv(permissionStyles)()
</script>

<template>
  <dl data-slot="permission-fields">
    <div v-for="field in fields" :key="field.name" :class="ui.field()">
      <dt :class="ui.fieldName()">{{ field.name }}</dt>
      <dd dir="ltr" :class="ui.fieldValue()">{{ field.value }}</dd>
    </div>
  </dl>
</template>
