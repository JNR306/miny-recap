<script setup lang="ts">
import '@oreui-web/vue/styles.css'
import { computed, ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { ProgressBar } from '@oreui-web/vue/progress-bar'
import { Textfield } from '@oreui-web/vue/textfield'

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
  validateAdvancementsDirectory,
  validateLogsDirectory,
  validateStatisticsDirectory,
} from '../importer/minecraft-validation'

type FolderType = 'statistics' | 'logs' | 'advancements'
type Screen = 'folders' | 'progress' | 'matching' | 'results'

const statisticsInput = ref<HTMLInputElement | null>(null)
const logsInput = ref<HTMLInputElement | null>(null)
const advancementsInput = ref<HTMLInputElement | null>(null)

const selectedDirectories = ref<Record<FolderType, File[]>>({
  statistics: [],
  logs: [],
  advancements: [],
})

const validationSummaries = ref<Record<FolderType, string>>({
  statistics: '',
  logs: '',
  advancements: '',
})

const errors = ref<Record<FolderType, string>>({
  statistics: '',
  logs: '',
  advancements: '',
})

const warnings = ref<Record<FolderType, string>>({
  statistics: '',
  logs: '',
  advancements: '',
})

const validating = ref<Record<FolderType, boolean>>({
  statistics: false,
  logs: false,
  advancements: false,
})

const screen = ref<Screen>('folders')
const importing = ref(false)
const matchingPlayers = ref(false)
const progressHeading = ref('Preparing import')
const progressMessage = ref('Starting local import...')
const progressPercent = ref(0)
const progressError = ref('')
const importResult = ref<LocalImportSummary | null>(null)
const pendingMatch = ref<PreparedImportResult | null>(null)
const playerNameAssignments = ref<Record<string, string>>({})

interface RecapLink {
  playerKey: string
  name: string
  uuid: string
  url: string
  payloadSizeBytes: number
}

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

function clearImportState() {
  screen.value = 'folders'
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

function openDirectoryPicker(source: FolderType) {
  const inputs = {
    statistics: statisticsInput.value,
    logs: logsInput.value,
    advancements: advancementsInput.value,
  }

  inputs[source]?.click()
}

function removeDirectory(source: FolderType) {
  selectedDirectories.value[source] = []
  validationSummaries.value[source] = ''
  errors.value[source] = ''
  warnings.value[source] = ''
  clearImportState()
}

async function handleDirectoryChange(source: FolderType, event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''
  if (files.length === 0) return

  clearImportState()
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
    // File-level progress is intentionally approximate because JSON and log file sizes vary.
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

function formatPayloadSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  return `${(sizeBytes / 1024).toFixed(1)} KB`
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
    progressPercent.value = 100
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

    progressPercent.value = 90 + Math.round(((index + 1) / matchedPlayers.length) * 10)
  }

  recapLinks.value = generatedLinks.sort((a, b) => a.name.localeCompare(b.name))
  progressPercent.value = 100
  progressMessage.value = `Created ${generatedLinks.length.toLocaleString()} player stories.`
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
    screen.value = 'results'
  } finally {
    matchingPlayers.value = false
  }
}

async function startImport() {
  if (
    importing.value ||
    selectedDirectories.value.statistics.length === 0 ||
    Object.values(validating.value).some(Boolean)
  ) {
    return
  }

  importing.value = true
  screen.value = 'progress'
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

  try {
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

    if (preparedImport.unmatchedPlayers.length > 0) {
      screen.value = 'matching'
      return
    }

    await completeImport(preparedImport.summary.importId, {})
  } catch (error) {
    progressError.value = error instanceof Error
      ? error.message
      : 'The import or analysis failed. Please try again.'
  } finally {
    importing.value = false
  }
}

async function continuePlayerMatching() {
  if (!pendingMatch.value || !canCompletePlayerMatching.value) return

  screen.value = 'progress'

  try {
    await completeImport(
      pendingMatch.value.summary.importId,
      playerNameAssignments.value,
    )
  } catch (error) {
    progressError.value = error instanceof Error
      ? error.message
      : 'Player analysis failed. You can retry without importing the folders again.'
  }
}

async function retryProgress() {
  progressError.value = ''

  if (pendingMatch.value) {
    try {
      await completeImport(
        pendingMatch.value.summary.importId,
        playerNameAssignments.value,
      )
    } catch (error) {
      progressError.value = error instanceof Error
        ? error.message
        : 'Player analysis failed. Please try again.'
    }
    return
  }

  if (importResult.value) {
    try {
      await generateRecapLinks(importResult.value.importId)
      screen.value = 'results'
    } catch (error) {
      progressError.value = error instanceof Error
        ? error.message
        : 'The recap links could not be generated.'
    }
    return
  }

  await startImport()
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

function startNewImport() {
  clearImportState()
}
</script>

<template>
  <main class="page">
    <section v-if="screen === 'folders'" class="content">
      <h1>Select data folders</h1>

      <p class="privacy-note">
        Your data stays on your computer. All selected files are processed and analysed locally
        in your browser. Nothing is uploaded to a server.
      </p>

      <input
        ref="statisticsInput"
        class="directory-input"
        type="file"
        webkitdirectory
        multiple
        @change="handleDirectoryChange('statistics', $event)"
      />

      <input
        ref="logsInput"
        class="directory-input"
        type="file"
        webkitdirectory
        multiple
        @change="handleDirectoryChange('logs', $event)"
      />

      <input
        ref="advancementsInput"
        class="directory-input"
        type="file"
        webkitdirectory
        multiple
        @change="handleDirectoryChange('advancements', $event)"
      />

      <Container variant="dark" class="selection-panel">
        <Container variant="light" class="source-panel">
          <div class="source-details">
            <div class="source-heading">
              <span class="source-name">Statistics</span>
            </div>

            <div class="source-path">
              <code>&lt;world&gt;/players/stats/</code> (26.1+) or
              <code>&lt;world&gt;/stats/</code> (older)
            </div>

            <p v-if="validating.statistics" class="validation-progress" aria-live="polite">
              Checking folder structure and files...
            </p>
            <p v-else-if="validationSummaries.statistics" class="selected">
              {{ validationSummaries.statistics }}
            </p>
            <p v-if="warnings.statistics" class="validation-warning" role="status">
              {{ warnings.statistics }}
            </p>
            <p v-if="errors.statistics" class="error" role="alert">
              {{ errors.statistics }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="validating.statistics || importing || matchingPlayers"
              @click="openDirectoryPicker('statistics')"
            >
              {{ selectedDirectories.statistics.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>
            <Button
              v-if="selectedDirectories.statistics.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="importing || matchingPlayers"
              @click="removeDirectory('statistics')"
            >
              Remove folder
            </Button>
          </div>
        </Container>

        <Container variant="light" class="source-panel">
          <div class="source-details">
            <div class="source-heading">
              <span class="source-name">Advancements</span>
              <span class="optional-label">Optional</span>
            </div>

            <div class="source-path">
              <code>&lt;world&gt;/players/advancements/</code> (26.1+) or
              <code>&lt;world&gt;/advancements/</code> (older)
            </div>

            <p v-if="validating.advancements" class="validation-progress" aria-live="polite">
              Checking folder structure and files...
            </p>
            <p v-else-if="validationSummaries.advancements" class="selected">
              {{ validationSummaries.advancements }}
            </p>
            <p v-if="warnings.advancements" class="validation-warning" role="status">
              {{ warnings.advancements }}
            </p>
            <p v-if="errors.advancements" class="error" role="alert">
              {{ errors.advancements }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="validating.advancements || importing || matchingPlayers"
              @click="openDirectoryPicker('advancements')"
            >
              {{
                selectedDirectories.advancements.length > 0
                  ? 'Change folder'
                  : 'Select folder'
              }}
            </Button>
            <Button
              v-if="selectedDirectories.advancements.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="importing || matchingPlayers"
              @click="removeDirectory('advancements')"
            >
              Remove folder
            </Button>
          </div>
        </Container>

        <Container variant="light" class="source-panel">
          <div class="source-details">
            <div class="source-heading">
              <span class="source-name">Server logs</span>
              <span class="optional-label">Optional</span>
            </div>

            <div class="source-path">
              <code>logs/</code>
            </div>

            <p v-if="validating.logs" class="validation-progress" aria-live="polite">
              Checking folder structure and log files...
            </p>
            <p v-else-if="validationSummaries.logs" class="selected">
              {{ validationSummaries.logs }}
            </p>
            <p v-if="warnings.logs" class="validation-warning" role="status">
              {{ warnings.logs }}
            </p>
            <p v-if="errors.logs" class="error" role="alert">
              {{ errors.logs }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="validating.logs || importing || matchingPlayers"
              @click="openDirectoryPicker('logs')"
            >
              {{ selectedDirectories.logs.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>
            <Button
              v-if="selectedDirectories.logs.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="importing || matchingPlayers"
              @click="removeDirectory('logs')"
            >
              Remove folder
            </Button>
          </div>
        </Container>
      </Container>

      <div class="import-actions">
        <Button
          type="button"
          class="import-button"
          :disabled="
            importing ||
            matchingPlayers ||
            selectedDirectories.statistics.length === 0 ||
            validating.statistics ||
            validating.advancements ||
            validating.logs
          "
          :loading="importing"
          @click="startImport"
        >
          Import &amp; Analyse
        </Button>
      </div>
    </section>

    <section v-else-if="screen === 'progress'" class="content progress-content" aria-live="polite">
      <h1>{{ progressHeading }}</h1>
      <p class="privacy-note">
        Your Minecraft data is being processed locally in this browser. Nothing is uploaded.
      </p>

      <Container variant="dark" class="progress-panel">
        <div class="import-progress-track">
          <ProgressBar
            class="import-progress-bar"
            :value="progressPercent"
            :max="100"
            variant="plain"
            aria-label="Import progress"
          />
        </div>
        <p class="progress-message">{{ progressMessage }}</p>
        <p v-if="progressError" class="error" role="alert">{{ progressError }}</p>

        <div v-if="progressError" class="progress-actions">
          <Button type="button" @click="retryProgress">Try again</Button>
          <Button type="button" color="secondary" @click="startNewImport">
            Back to folders
          </Button>
        </div>
      </Container>
    </section>

    <section v-else-if="screen === 'matching' && pendingMatch" class="content matching-content">
      <h1>Match player identities</h1>

      <p class="privacy-note">
        Some player UUIDs could not be matched automatically. Select a detected name or enter the
        correct name manually. Matching stays local in your browser.
      </p>

      <p class="matching-summary">
        {{ pendingMatch.summary.playerCount - pendingMatch.unmatchedPlayers.length }} players were
        matched automatically. {{ pendingMatch.unmatchedPlayers.length }} UUID-based
        {{ pendingMatch.unmatchedPlayers.length === 1 ? 'player needs' : 'players need' }} a name
        assignment before analysis can continue.
      </p>

      <Container variant="dark" class="matching-panel">
        <Container
          v-for="player in pendingMatch.unmatchedPlayers"
          :key="player.uuid"
          variant="light"
          class="player-match-row"
        >
          <div class="player-match-details">
            <span class="player-match-label">Player UUID</span>
            <code>{{ player.uuid }}</code>
          </div>
          <div class="player-match-input">
            <Textfield
              :id="`player-name-${player.uuid}`"
              v-model="playerNameAssignments[player.uuid]"
              label="Player name"
              :max-length="32"
              list="detected-player-names"
              autocomplete="off"
              placeholder="Select a detected name or enter one"
            />
          </div>
        </Container>
      </Container>

      <datalist id="detected-player-names">
        <option
          v-for="name in pendingMatch.availablePlayerNames"
          :key="name.toLocaleLowerCase('en-US')"
          :value="name"
        />
      </datalist>

      <p v-if="pendingMatch.availablePlayerNames.length > 0" class="matching-hint">
        {{ pendingMatch.availablePlayerNames.length }} distinct names were found in the selected
        logs. You can also enter a name that does not appear there.
      </p>
      <p v-else class="matching-hint">
        No player names could be extracted from the selected logs. Enter the names manually.
      </p>
      <p class="matching-hint">
        Each UUID must have a different name. The same name cannot safely identify multiple UUIDs.
      </p>

      <div class="import-actions">
        <Button
          type="button"
          class="import-button"
          :disabled="!canCompletePlayerMatching"
          @click="continuePlayerMatching"
        >
          Continue
        </Button>
        <Button type="button" color="secondary" @click="startNewImport">
          Back to folders
        </Button>
      </div>
    </section>

    <section v-else-if="screen === 'results' && importResult" class="content results-content">
      <h1>Generated player stories</h1>
      <p class="privacy-note">
        Analysis is complete. Each link contains only the player's identity and four compact story
        highlights, not the complete statistics.
      </p>

      <p v-if="recapLinkNotice" class="validation-warning" role="status">
        {{ recapLinkNotice }}
      </p>

      <Container v-if="recapLinks.length > 0" variant="dark" class="recap-link-list">
        <Container
          v-for="recap in recapLinks"
          :key="recap.playerKey"
          variant="light"
          class="recap-link-row"
        >
          <div class="recap-player-details">
            <strong>{{ recap.name }}</strong>
            <code>{{ recap.uuid }}</code>
            <span>Story payload: {{ formatPayloadSize(recap.payloadSizeBytes) }}</span>
          </div>
          <div class="recap-link-actions">
            <Button :href="recap.url" target="_blank" rel="noopener noreferrer">
              Open story
            </Button>
            <Button type="button" color="secondary" @click="copyRecapLink(recap)">
              {{ copiedRecapKey === recap.playerKey ? 'Copied' : 'Copy link' }}
            </Button>
          </div>
        </Container>
      </Container>

      <p v-else-if="!recapLinkNotice" class="validation-progress">
        No player stories were generated.
      </p>

      <div class="results-summary">
        <span>{{ importResult.pagePlayerCount.toLocaleString() }} player identities analyzed</span>
        <span>{{ recapLinks.length.toLocaleString() }} shareable stories generated</span>
      </div>

      <div class="import-actions">
        <Button type="button" @click="startNewImport">New import</Button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.progress-content {
  width: 100%;
}

.progress-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 22px;
}

.import-progress-track {
  display: block;
  width: 100%;
  min-width: 0;
  min-height: 12px;
}

.import-progress-bar {
  display: block;
  width: 100%;
  --ore-progress-bar-unit: 8px;
  --ore-progress-bar-frame: rgba(255, 255, 255, 0.18);
  --ore-progress-bar-fill: var(--ore-color-primary-background, #78a94b);
}

:deep(.import-progress-bar.ore-progress-bar-track),
:deep(.import-progress-bar .ore-progress-bar-track) {
  display: block;
  width: 100%;
  min-height: 12px;
}

.progress-message {
  min-height: 1.5em;
}

.progress-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.matching-content,
.results-content {
  width: 100%;
}

.matching-summary {
  margin: 20px 0 12px;
}

.matching-panel {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
}

.player-match-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 16px;
}

.player-match-row + .player-match-row {
  border-top: 2px solid var(--ore-container-divider, rgba(0, 0, 0, 0.16));
}

.player-match-details,
.player-match-input {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 6px;
}

.player-match-details code {
  overflow-wrap: anywhere;
}

.player-match-label {
  font-size: 0.85rem;
  font-weight: 600;
}

.player-match-input {
  flex: 1;
  max-width: 360px;
}

.matching-hint {
  margin-top: 10px;
  font-size: 0.9rem;
  opacity: 0.8;
}

.recap-results-description {
  max-width: 760px;
}

.recap-link-list {
  display: flex;
  flex-direction: column;
  gap: 0 !important;
  padding: 0;
}

.recap-link-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
}

.recap-link-row + .recap-link-row {
  border-top: 2px solid var(--ore-container-divider, rgba(0, 0, 0, 0.16));
}

.recap-player-details {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.recap-player-details code,
.recap-player-details span {
  overflow-wrap: anywhere;
  font-size: 0.85rem;
}

.recap-link-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.results-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 20px;
  margin-top: 12px;
  opacity: 0.8;
  font-size: 0.9rem;
}

@media (max-width: 640px) {
  .player-match-row,
  .recap-link-row {
    align-items: stretch;
    flex-direction: column;
  }

  .player-match-input {
    max-width: none;
  }

  .recap-link-actions {
    width: 100%;
  }
}
</style>
