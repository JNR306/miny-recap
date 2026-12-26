import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { createPlayerStoryUrl, encodePlayerStory } from '../../../../packages/encoding/src'

import {
  completePlayerMatching,
  getImportPageDataByType,
  getPlayerPageData,
  importMinecraftData,
  type ImportProgress,
  type LocalImportSummary,
  type PreparedImportResult,
} from '../importer/local-database'

import {
  clearLocalImportDatabase,
  deleteLocalImportData,
} from '../importer/local-database-cleanup'

import {
  validateAdvancementsDirectory,
  validateLogsDirectory,
  validateStatisticsDirectory,
} from '../importer/minecraft-validation'

export type FolderType = 'statistics' | 'logs' | 'advancements'
export type ProgressOutcome = 'matching' | 'results' | 'error'

export interface RecapLink {
  playerKey: string
  name: string
  uuid: string
  url: string
  payloadSizeBytes: number
}

const emptyFolderRecord = <T>(value: T): Record<FolderType, T> => ({
  statistics: value,
  logs: value,
  advancements: value,
})

export const useGeneratorImportStore = defineStore('generator-import', () => {
  const selectedDirectories = ref<Record<FolderType, File[]>>({
    statistics: [],
    logs: [],
    advancements: [],
  })
  const validationSummaries = ref<Record<FolderType, string>>(emptyFolderRecord(''))
  const errors = ref<Record<FolderType, string>>(emptyFolderRecord(''))
  const warnings = ref<Record<FolderType, string>>(emptyFolderRecord(''))
  const validating = ref<Record<FolderType, boolean>>(emptyFolderRecord(false))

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

  const recapLinks = ref<RecapLink[]>([])
  const recapLinkNotice = ref('')
  const copiedRecapKey = ref<string | null>(null)

  const canCompletePlayerMatching = computed(() => {
    if (!pendingMatch.value || matchingPlayers.value) return false

    const assignedNames = new Set<string>()

    for (const player of pendingMatch.value.unmatchedPlayers) {
      const name = playerNameAssignments.value[player.uuid]?.trim()
      if (!name || name.length > 32) return false

      const normalizedName = name.toLocaleLowerCase('en-US')
      if (assignedNames.has(normalizedName)) return false
      assignedNames.add(normalizedName)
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
    recapLinks.value = []
    recapLinkNotice.value = ''
    copiedRecapKey.value = null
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
    recapLinks.value = []
    recapLinkNotice.value = ''
    copiedRecapKey.value = null
  }

  function startNewImport() {
    resetWorkflowState()
  }

  function removeDirectory(source: FolderType) {
    selectedDirectories.value[source] = []
    validationSummaries.value[source] = ''
    errors.value[source] = ''
    warnings.value[source] = ''
    resetWorkflowState()
  }

  async function handleDirectoryChange(source: FolderType, files: File[]) {
    if (files.length === 0) return

    resetWorkflowState()
    selectedDirectories.value[source] = []
    validationSummaries.value[source] = ''
    errors.value[source] = ''
    warnings.value[source] = ''
    validating.value[source] = true

    try {
      const validators = {
        statistics: validateStatisticsDirectory,
        logs: validateLogsDirectory,
        advancements: validateAdvancementsDirectory,
      }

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

  function updateImportProgress(progress: ImportProgress) {
    progressMessage.value = progress.message

    if (progress.totalFiles > 0) {
      const completedRatio = progress.completedFiles / progress.totalFiles

      // File-level progress is approximate because JSON and log file sizes vary.
      progressPercent.value = Math.max(
        progressPercent.value,
        Math.min(48, Math.round(4 + completedRatio * 44)),
      )
    }
  }

  function getViewerBaseUrl(): string {
    const configuredViewerUrl = import.meta.env.VITE_RECAP_VIEWER_URL

    if (configuredViewerUrl?.trim()) {
      return new URL(configuredViewerUrl, window.location.origin).toString()
    }

    if (import.meta.env.DEV) {
      return new URL(`${window.location.protocol}//${window.location.hostname}:5174/`).toString()
    }

    const viewerPath = import.meta.env.BASE_URL.replace(/generator\/?$/, '')
    return new URL(viewerPath || '/', window.location.origin).toString()
  }

  async function generateRecapLinks(importId: string) {
    progressHeading.value = 'Creating player stories'
    progressMessage.value = 'Preparing compact story highlights...'
    progressPercent.value = Math.max(progressPercent.value, 90)
    recapLinks.value = []
    recapLinkNotice.value = ''
    copiedRecapKey.value = null

    const overviewPages = await getImportPageDataByType(importId, 'player-overview')
    const matchedPlayers = overviewPages.filter(
      (page) => page.pageType === 'player-overview' && page.playerUuid !== null,
    )

    if (matchedPlayers.length === 0) {
      recapLinkNotice.value =
        'No UUID-backed player identities were found. Log-only identities cannot be matched reliably to statistics and advancements.'

      progressPercent.value = 98
      progressMessage.value = 'Removing imported source data from this browser...'
      await deleteLocalImportData(importId)

      progressPercent.value = 100
      progressMessage.value = 'No shareable stories were found. Temporary import data was removed.'
      return
    }

    const viewerBaseUrl = getViewerBaseUrl()
    const generatedLinks: RecapLink[] = []

    for (let index = 0; index < matchedPlayers.length; index += 1) {
      const overviewPage = matchedPlayers[index]!
      if (overviewPage.pageType !== 'player-overview' || !overviewPage.playerUuid) continue

      progressMessage.value = `Creating story for ${overviewPage.playerName || overviewPage.playerUuid}...`

      const pages = await getPlayerPageData(importId, overviewPage.playerKey)
      const encodedPayload = await encodePlayerStory(pages)

      generatedLinks.push({
        playerKey: overviewPage.playerKey,
        name: overviewPage.playerName || overviewPage.playerUuid,
        uuid: overviewPage.playerUuid,
        url: createPlayerStoryUrl(encodedPayload, viewerBaseUrl),
        payloadSizeBytes: new TextEncoder().encode(encodedPayload).length,
      })

      progressPercent.value = 90 + Math.round(((index + 1) / matchedPlayers.length) * 7)
    }

    recapLinks.value = generatedLinks.sort((a, b) => a.name.localeCompare(b.name))

    progressPercent.value = 98
    progressMessage.value = 'Removing imported statistics, logs and intermediate data...'

    await deleteLocalImportData(importId)

    progressPercent.value = 100
    progressMessage.value = `Created ${generatedLinks.length.toLocaleString()} player stories. Temporary import data was removed.`
  }

  async function completeImport(importId: string, assignments: Record<string, string>) {
    matchingPlayers.value = true
    progressError.value = ''
    progressHeading.value = 'Analyzing player data'
    progressMessage.value = 'Generating the four story highlights for each player...'
    progressPercent.value = Math.max(progressPercent.value, 50)

    try {
      const completedImport = await completePlayerMatching(
        importId,
        assignments,
        (progress) => {
          progressMessage.value = progress.message

          const identityProgress = progress.message.match(/(\d+) of (\d+) identities completed/i)

          if (identityProgress) {
            const completed = Number(identityProgress[1])
            const total = Number(identityProgress[2])
            const ratio = total > 0 ? completed / total : 1

            progressPercent.value = Math.max(
              progressPercent.value,
              Math.min(88, Math.round(52 + ratio * 36)),
            )
          } else if (progress.message.startsWith('Analysis complete')) {
            progressPercent.value = Math.max(progressPercent.value, 88)
          }
        },
      )

      importResult.value = completedImport
      pendingMatch.value = null
      playerNameAssignments.value = {}

      await generateRecapLinks(completedImport.importId)
    } finally {
      matchingPlayers.value = false
    }
  }

  async function startImport(): Promise<ProgressOutcome> {
    if (
      importing.value ||
      selectedDirectories.value.statistics.length === 0 ||
      Object.values(validating.value).some(Boolean)
    ) {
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

      const preparedImport = await importMinecraftData(
        {
          statistics: selectedDirectories.value.statistics,
          advancements: selectedDirectories.value.advancements,
          logs: selectedDirectories.value.logs,
        },
        updateImportProgress,
      )

      pendingMatch.value = preparedImport
      playerNameAssignments.value = Object.fromEntries(
        preparedImport.unmatchedPlayers.map((player) => [player.uuid, '']),
      )

      if (preparedImport.unmatchedPlayers.length > 0) return 'matching'

      await completeImport(preparedImport.summary.importId, {})
      return 'results'
    } catch (error) {
      progressError.value = error instanceof Error
        ? error.message
        : 'The import or analysis failed. Please try again.'

      return 'error'
    } finally {
      importing.value = false
    }
  }

  async function continuePlayerMatching(): Promise<boolean> {
    if (!pendingMatch.value || !canCompletePlayerMatching.value) return false

    try {
      await completeImport(
        pendingMatch.value.summary.importId,
        playerNameAssignments.value,
      )

      return true
    } catch (error) {
      progressError.value = error instanceof Error
        ? error.message
        : 'Player analysis failed. You can retry without importing the folders again.'

      return false
    }
  }

  async function retryProgress(): Promise<ProgressOutcome> {
    progressError.value = ''

    if (pendingMatch.value) {
      try {
        await completeImport(
          pendingMatch.value.summary.importId,
          playerNameAssignments.value,
        )

        return 'results'
      } catch (error) {
        progressError.value = error instanceof Error
          ? error.message
          : 'Player analysis failed. Please try again.'

        return 'error'
      }
    }

    if (importResult.value) {
      try {
        await generateRecapLinks(importResult.value.importId)
        return 'results'
      } catch (error) {
        progressError.value = error instanceof Error
          ? error.message
          : 'The recap links could not be generated.'

        return 'error'
      }
    }

    return startImport()
  }

  async function copyRecapLink(recap: RecapLink) {
    try {
      await navigator.clipboard.writeText(recap.url)
      copiedRecapKey.value = recap.playerKey
    } catch {
      recapLinkNotice.value =
        'The link could not be copied automatically. Open the story and copy its address from the browser.'
    }
  }

  return {
    selectedDirectories,
    validationSummaries,
    errors,
    warnings,
    validating,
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
    recapLinks,
    recapLinkNotice,
    copiedRecapKey,
    canCompletePlayerMatching,
    prepareImport,
    startNewImport,
    removeDirectory,
    handleDirectoryChange,
    startImport,
    continuePlayerMatching,
    retryProgress,
    copyRecapLink,
  }
})
