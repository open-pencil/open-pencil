<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { jsonLines } from '@/app/shell/permission/json'
import type { ToolCallField } from '@/app/shell/permission/tool-call'
import permissionFieldStyles from '@/theme/permission/fields'

/** A call's input as the person is asked about it: each field's name over its value. */
const { fields } = defineProps<{ fields: ToolCallField[] }>()

const ui = tv(permissionFieldStyles)()
/** How far past its indent a wrapped JSON line continues, in characters (`line`'s text indent). */
const JSON_HANG = 2
</script>

<template>
  <dl data-slot="permission-fields" :class="ui.root()">
    <div v-for="field in fields" :key="field.name" :class="ui.field()">
      <dt :class="ui.name()">{{ field.name }}</dt>
      <dd v-if="field.value.kind === 'list'" :class="ui.list()">
        <span
          v-for="(item, index) in field.value.items"
          :key="index"
          dir="ltr"
          :class="ui.item()"
          >{{ item }}</span
        >
      </dd>
      <dd v-else-if="field.value.kind === 'json'" dir="ltr" :class="ui.json()">
        <!-- A wrapped line hangs past its own indent, so the next key still starts the line. -->
        <div
          v-for="(line, index) in jsonLines(field.value.json)"
          :key="index"
          :class="ui.line()"
          :style="{ paddingInlineStart: `${line.indent + JSON_HANG}ch` }"
        >
          <span
            v-for="(token, at) in line.tokens"
            :key="at"
            :class="ui.token({ tone: token.tone })"
            >{{ token.text }}</span
          >
        </div>
      </dd>
      <dd v-else :class="ui[field.value.kind]()">{{ field.value.text }}</dd>
    </div>
  </dl>
</template>
