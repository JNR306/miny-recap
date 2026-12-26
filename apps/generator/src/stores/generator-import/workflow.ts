import { computed, ref } from 'vue'
import {
  clearLocalImportDatabase,
  completePlayerMatching,
  importMinecraftData,
  type ImportProgress,
  type LocalImportSummary,
  type PreparedImportResult,
} from '../../importer'
import { createDirectorySelection } from './directories'
import { createRecapGeneration } from './recap-generation'
import type { ProgressOutcome } from './types'

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function createGeneratorImportWorkflow() {
  const workflowActive = ref(false)
  const importing = ref(false)
  const matchingPlayers = ref(false)
  const progressHeading = ref('Preparing import')
  const progressMessage = ref('Starting local import...')
  const progressPercent = ref(0)
  const progressError = ref('')
  const importResult = ref<LocalImportSummary | null>(null)
  const pendingMatch = ref<PreparedImportResult | null>(null)
  const playerNameAssignments = ref<Record<string, string>>({})

  const recap = createRecapGeneration({ progressHeading, progressMessage, progressPercent })
  const directories = createDirectorySelection(resetWorkflowState)

  const canCompletePlayerMatching = computed(() => {
    if (!pendingMatch.value || matchingPlayers.value) return false
    const names = new Set<string>()
    for (const player of pendingMatch.value.unmatchedPlayers) {
      const name = playerNameAssignments.value[player.uuid]?.trim()
      if (!name || name.length > 32) return false
      const normalized = name.toLocaleLowerCase('en-US')
      if (names.has(normalized)) return false
      names.add(normalized)
    }
    return true
  })

  function resetWorkflowState() {
    workflowActive.value = false
    importing.value = false
    matchingPlayers.value = false
    progressHeading.value = 'Preparing import'
    progressMessage.value = 'Starting local import...'
    progressPercent.value = 0
    progressError.value = ''
    importResult.value = null
    pendingMatch.value = null
    playerNameAssignments.value = {}
    recap.reset()
  }

  function prepareImport() {
    workflowActive.value = true
    importing.value = false
    matchingPlayers.value = false
    progressHeading.value = 'Importing Minecraft data'
    progressMessage.value = 'Reading the selected folders...'
    progressPercent.value = 0
    progressError.value = ''
    importResult.value = null
    pendingMatch.value = null
    playerNameAssignments.value = {}
    recap.reset()
  }

  function startNewImport() {
    resetWorkflowState()
  }

  function updateImportProgress(progress: ImportProgress) {
    progressMessage.value = progress.message
    if (progress.totalFiles === 0) return
    const ratio = progress.completedFiles / progress.totalFiles
    progressPercent.value = Math.max(progressPercent.value, Math.min(48, Math.round(4 + ratio * 44)))
  }

  async function completeImport(importId: string, assignments: Record<string, string>) {
    matchingPlayers.value = true
    progressError.value = ''
    progressHeading.value = 'Analyzing player data'
    progressMessage.value = 'Generating story slides for each player...'
    progressPercent.value = Math.max(progressPercent.value, 50)

    try {
      const completed = await completePlayerMatching(importId, assignments, (progress) => {
        progressMessage.value = progress.message
        const match = progress.message.match(/(\d+) of (\d+) identities completed/i)
        if (match) {
          const ratio = Number(match[2]) > 0 ? Number(match[1]) / Number(match[2]) : 1
          progressPercent.value = Math.max(progressPercent.value, Math.min(88, Math.round(52 + ratio * 36)))
        } else if (progress.message.startsWith('Analysis complete')) {
          progressPercent.value = Math.max(progressPercent.value, 88)
        }
      })

      importResult.value = completed
      pendingMatch.value = null
      playerNameAssignments.value = {}
      await recap.generate(completed.importId)
    } finally {
      matchingPlayers.value = false
    }
  }

  async function startImport(): Promise<ProgressOutcome> {
    if (importing.value || directories.selectedDirectories.value.statistics.length === 0 ||
      Object.values(directories.validating.value).some(Boolean)) {
      progressError.value = 'Select a valid statistics folder before starting the import.'
      return 'error'
    }

    importing.value = true
    progressError.value = ''
    progressHeading.value = 'Preparing import'
    progressMessage.value = 'Removing data from previous generations...'
    progressPercent.value = 0

    try {
      await clearLocalImportDatabase()
      progressHeading.value = 'Importing Minecraft data'
      progressMessage.value = 'Reading the selected folders...'

      const prepared = await importMinecraftData({
        statistics: directories.selectedDirectories.value.statistics,
        advancements: directories.selectedDirectories.value.advancements,
        logs: directories.selectedDirectories.value.logs,
      }, updateImportProgress)

      pendingMatch.value = prepared
      playerNameAssignments.value = Object.fromEntries(
        prepared.unmatchedPlayers.map((player) => [player.uuid, '']),
      )
      if (prepared.unmatchedPlayers.length > 0) return 'matching'

      await completeImport(prepared.summary.importId, {})
      return 'results'
    } catch (error) {
      progressError.value = errorMessage(error, 'The import or analysis failed. Please try again.')
      return 'error'
    } finally {
      importing.value = false
    }
  }

  async function continuePlayerMatching(): Promise<boolean> {
    if (!pendingMatch.value || !canCompletePlayerMatching.value) return false
    try {
      await completeImport(pendingMatch.value.summary.importId, playerNameAssignments.value)
      return true
    } catch (error) {
      progressError.value = errorMessage(error, 'Player analysis failed. You can retry without importing the folders again.')
      return false
    }
  }

  async function retryProgress(): Promise<ProgressOutcome> {
    progressError.value = ''
    try {
      if (pendingMatch.value) {
        await completeImport(pendingMatch.value.summary.importId, playerNameAssignments.value)
        return 'results'
      }
      if (importResult.value) {
        if (recap.recapLinksGenerated.value) {
          await recap.removeTemporaryImportData(importResult.value.importId)
        } else {
          await recap.generate(importResult.value.importId)
        }
        return 'results'
      }
      return startImport()
    } catch (error) {
      progressError.value = errorMessage(error, 'The player analysis or recap generation failed. Please try again.')
      return 'error'
    }
  }

  return {
    ...directories,
    recapLinks: recap.recapLinks,
    recapLinkNotice: recap.recapLinkNotice,
    copiedRecapKey: recap.copiedRecapKey,
    workflowActive,
    importing,
    matchingPlayers,
    progressHeading,
    progressMessage,
    progressPercent,
    progressError,
    importResult,
    pendingMatch,
    playerNameAssignments,
    canCompletePlayerMatching,
    prepareImport,
    startNewImport,
    startImport,
    continuePlayerMatching,
    retryProgress,
    copyRecapLink: recap.copy,
  }
}
