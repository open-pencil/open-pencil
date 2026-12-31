<script setup lang="ts">
import AppSkeleton from '@/components/ui/feedback/AppSkeleton.vue'
import { useSkeletonUI } from '@/components/ui/feedback/skeleton'

import SpecimenGroup from './SpecimenGroup.vue'

const { classes: skeleton } = useSkeletonUI()
</script>

<template>
  <SpecimenGroup label="group · bar" layout="column">
    <div :class="skeleton.group" class="flex w-64 flex-col gap-2">
      <AppSkeleton class="w-40" />
      <AppSkeleton class="w-full" />
      <AppSkeleton class="w-24" />
    </div>
  </SpecimenGroup>
</template>
