import { ref } from 'vue'
import {
  validateAdvancementsDirectory,
  validateLogsDirectory,
  validateStatisticsDirectory,
  type DirectoryValidationResult,
} from '../../importer/minecraft-validation'
import { emptyFolderRecord, type FolderType } from './types'

export function createDirectorySelection(resetWorkflowState: () => void) {
  const selectedDirectories = ref<Record<FolderType, File[]>>({
    statistics: [],
    logs: [],
    advancements: [],
  })
  const validationSummaries = ref(emptyFolderRecord(''))
  const errors = ref(emptyFolderRecord(''))
  const warnings = ref(emptyFolderRecord(''))
  const validating = ref(emptyFolderRecord(false))

  const validators: Record<FolderType, (files: File[]) => Promise<DirectoryValidationResult>> = {
    statistics: validateStatisticsDirectory,
    logs: validateLogsDirectory,
    advancements: validateAdvancementsDirectory,
  }

  function clearFolderState(source: FolderType) {
    selectedDirectories.value[source] = []
    validationSummaries.value[source] = ''
    errors.value[source] = ''
    warnings.value[source] = ''
  }

  function removeDirectory(source: FolderType) {
    clearFolderState(source)
    resetWorkflowState()
  }

  async function handleDirectoryChange(source: FolderType, files: File[]) {
    if (files.length === 0) return

    resetWorkflowState()
    clearFolderState(source)
    validating.value[source] = true

    try {
      const result = await validators[source](files)
      selectedDirectories.value[source] = result.files
      validationSummaries.value[source] = result.summary
      errors.value[source] = result.error ?? ''
      warnings.value[source] = result.warning ?? ''
    } catch {
      errors.value[source] =
        'The selected folder could not be read. Please check its contents and try again.'
    } finally {
      validating.value[source] = false
    }
  }

  return {
    selectedDirectories,
    validationSummaries,
    errors,
    warnings,
    validating,
    removeDirectory,
    handleDirectoryChange,
  }
}
