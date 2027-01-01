<script setup lang="ts">
import type { DesignIssueSeverity } from '@open-pencil/core/canvas'

import SeverityIcon from '@/components/ui/feedback/SeverityIcon.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const severities = variantValues<DesignIssueSeverity>(THEMED_COMPONENTS.severityIcon, 'severity')
</script>

<template>
  <SpecimenGroup label="severity">
    <span v-for="severity in severities" :key="severity" class="flex items-center gap-1.5 text-2xs">
      <SeverityIcon :severity="severity" />{{ severity }}
    </span>
  </SpecimenGroup>
</template>
