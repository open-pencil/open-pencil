<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useDocumentLibraryStatus, type LibraryIssue } from '@/app/libraries/status'
import type { AlertUI } from '@/components/ui/feedback/alert'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

const libraries = useMessages('panels/libraries')
const { issues, busy, allowAccess, locate, retry } = useDocumentLibraryStatus()

const stripUI: AlertUI = {
  root: 'items-start gap-2 rounded-none border-x-0 border-t-0 px-3 py-1.5',
  icon: 'mt-0.5 size-3.5',
  content: 'flex flex-wrap items-center gap-x-2',
  heading: 'min-w-0 flex-1',
  details: 'mt-1.5 grid basis-full gap-1 border-t border-border pt-2 pb-0.5'
}

const headline = computed(() => {
  const [only] = issues.value
  return issues.value.length === 1 && only
    ? libraries.value.libraryStatusOne({ name: only.name })
    : libraries.value.libraryStatusMany(issues.value.length)
})

function problemText(issue: LibraryIssue): string {
  const file = issue.fileName
  switch (issue.problem) {
    case 'access':
      return file ? libraries.value.libraryProblemAccess({ file }) : ''
    case 'missing':
      if (file) return libraries.value.libraryProblemMissing({ file })
      return issue.placed
        ? libraries.value.libraryProblemGone
        : libraries.value.libraryProblemUnplaced
    case 'elsewhere':
      return libraries.value.libraryProblemElsewhere
    case 'unavailable':
      return libraries.value.libraryProblemUnavailable
  }
}

const action =
  'shrink-0 rounded px-1.5 py-0.5 font-medium text-surface transition-colors hover:bg-hover disabled:opacity-50'
</script>

<template>
  <!-- The copies in the file still draw, so this says how to reach the library, not that anything broke. -->
  <AppAlert
    v-if="issues.length > 0"
    data-test-id="library-status-banner"
    tone="info"
    :heading="headline"
    announce="heading"
    :ui="stripUI"
  >
    <template #details>
      <div
        v-for="issue in issues"
        :key="issue.libraryId"
        data-test-id="library-status-issue"
        :data-problem="issue.problem"
        class="flex min-w-0 items-center gap-2"
      >
        <span class="min-w-0 flex-1 truncate">
          <strong>{{ issue.name }}</strong> · {{ problemText(issue) }}
        </span>
        <button
          v-if="issue.problem === 'access'"
          type="button"
          data-test-id="library-status-allow"
          :class="action"
          :disabled="busy !== null"
          @click="allowAccess(issue.libraryId)"
        >
          {{ libraries.allowLibraryAccess }}
        </button>
        <button
          v-if="issue.locatable"
          type="button"
          data-test-id="library-status-locate"
          :class="action"
          :disabled="busy !== null"
          @click="locate(issue.libraryId)"
        >
          {{ libraries.locateLibrary }}
        </button>
        <button
          v-if="issue.problem === 'unavailable'"
          type="button"
          data-test-id="library-status-retry"
          :class="action"
          :disabled="busy !== null"
          @click="retry(issue.libraryId)"
        >
          {{ libraries.retryLibrary }}
        </button>
      </div>
    </template>
  </AppAlert>
</template>
