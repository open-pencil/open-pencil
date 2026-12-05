import { ref } from 'vue'

/** Whether Manage libraries is open, and the section it opens on. */
export const libraryManagerOpen = ref(false)
export const libraryManagerSection = ref<'browse' | 'updates'>('browse')

/** Opens Manage libraries, on its updates when a file has some to review. */
export function openLibraryManager(section: 'browse' | 'updates' = 'browse'): void {
  libraryManagerSection.value = section
  libraryManagerOpen.value = true
}
