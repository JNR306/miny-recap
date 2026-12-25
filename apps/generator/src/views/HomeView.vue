<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { Textfield } from '@oreui-web/vue/textfield'

import { createPlayerRecapUrl, encodePlayerRecap } from '../../../../packages/encoding/src'
import type { StoredPlayerPageData } from '../../../../packages/schemas/src/pages'

import {
  completePlayerMatching,
  getImportPageData,
  importMinecraftData,
  type LocalImportSummary,
  type PreparedImportResult,
} from '../importer/local-database'

import {
  validateAdvancementsDirectory,
  validateLogsDirectory,
  validateStatisticsDirectory,
} from '../importer/minecraft-validation'

type FolderType = 'statistics' | 'logs' | 'advancements'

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

const importing = ref(false)
const matchingPlayers = ref(false)
const importProgress = ref('')
const importError = ref('')
const matchError = ref('')
const importResult = ref<LocalImportSummary | null>(null)
const pendingMatch = ref<PreparedImportResult | null>(null)
const playerNameAssignments = ref<Record<string, string>>({})

interface RecapLink {
  playerKey: string
  name: string
  uuid: string | null
  url: string
  payloadSizeBytes: number
}

const recapLinks = ref<RecapLink[]>([])
const generatingRecapLinks = ref(false)
const recapLinkError = ref('')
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
  importProgress.value = ''
  importError.value = ''
  matchError.value = ''
  importResult.value = null
  pendingMatch.value = null
  playerNameAssignments.value = {}
  recapLinks.value = []
  generatingRecapLinks.value = false
  recapLinkError.value = ''
  copiedRecapKey.value = null
}

function getViewerBaseUrl(): string {
  const configuredViewerUrl = import.meta.env.VITE_RECAP_VIEWER_URL

  if (configuredViewerUrl?.trim()) {
    return new URL(configuredViewerUrl, window.location.origin).toString()
  }

  if (import.meta.env.DEV) {
    return new URL(
      `${window.location.protocol}//${window.location.hostname}:5174/`,
    ).toString()
  }

  const viewerPath = import.meta.env.BASE_URL.replace(/generator\/?$/, '')
  return new URL(viewerPath || '/', window.location.origin).toString()
}

function formatPayloadSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  return `${(sizeBytes / 1024).toFixed(1)} KB`
}

async function generateRecapLinks(importId: string) {
  generatingRecapLinks.value = true
  recapLinkError.value = ''
  recapLinks.value = []
  copiedRecapKey.value = null

  try {
    const pageRecords = await getImportPageData(importId)
    const groupedPages = new Map<string, StoredPlayerPageData[]>()

    for (const page of pageRecords) {
      const playerPages = groupedPages.get(page.playerKey) ?? []
      playerPages.push(page)
      groupedPages.set(page.playerKey, playerPages)
    }

    if (groupedPages.size === 0) {
      throw new Error('No player page data was found for this import.')
    }

    const viewerBaseUrl = getViewerBaseUrl()
    const generatedLinks: RecapLink[] = []

    for (const [playerKey, pages] of groupedPages) {
      const overviewPage = pages.find((page) => page.pageType === 'player-overview')

      if (!overviewPage || overviewPage.pageType !== 'player-overview') {
        throw new Error(`The overview page for ${playerKey} is missing.`)
      }

      const encodedPayload = await encodePlayerRecap(pages)

      generatedLinks.push({
        playerKey,
        name: overviewPage.data.player.name || overviewPage.data.player.uuid || 'Unknown player',
        uuid: overviewPage.data.player.uuid,
        url: createPlayerRecapUrl(encodedPayload, viewerBaseUrl),
        payloadSizeBytes: encodedPayload.length,
      })
    }

    if (generatedLinks.length !== importResult.value?.pagePlayerCount) {
      throw new Error(
        `Generated ${generatedLinks.length} recap links for ${importResult.value?.pagePlayerCount ?? 0} player identities.`,
      )
    }

    recapLinks.value = generatedLinks.sort((a, b) => a.name.localeCompare(b.name))
  } catch (error) {
    recapLinkError.value = error instanceof Error
      ? error.message
      : 'The recap links could not be generated.'
  } finally {
    generatingRecapLinks.value = false
  }
}

async function copyRecapLink(recap: RecapLink) {
  try {
    await navigator.clipboard.writeText(recap.url)
    copiedRecapKey.value = recap.playerKey
  } catch {
    recapLinkError.value =
      'The link could not be copied automatically. Open the recap and copy its address from the browser.'
  }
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

async function finishPlayerMatching() {
  if (!pendingMatch.value || !canCompletePlayerMatching.value) return

  matchingPlayers.value = true
  matchError.value = ''
  importError.value = ''
  importProgress.value = 'Generating player pages...'

  try {
    const completedImport = await completePlayerMatching(
      pendingMatch.value.summary.importId,
      playerNameAssignments.value,
      (progress) => {
        importProgress.value = progress.message
      },
    )

    importResult.value = completedImport
    pendingMatch.value = null
    playerNameAssignments.value = {}
    importProgress.value = 'Compressing player data and creating recap links...'
    await generateRecapLinks(completedImport.importId)
    importProgress.value = ''
  } catch (error) {
    importProgress.value = ''
    matchError.value =
      error instanceof Error
        ? error.message
        : 'Player matching or page analysis failed. Please try again.'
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
  importProgress.value = 'Preparing the local database...'
  importError.value = ''
  matchError.value = ''
  importResult.value = null
  pendingMatch.value = null
  playerNameAssignments.value = {}
  recapLinks.value = []
  recapLinkError.value = ''
  copiedRecapKey.value = null

  try {
    const preparedImport = await importMinecraftData(
      {
        statistics: selectedDirectories.value.statistics,
        advancements: selectedDirectories.value.advancements,
        logs: selectedDirectories.value.logs,
      },
      (progress) => {
        importProgress.value = progress.message
      },
    )

    pendingMatch.value = preparedImport
    playerNameAssignments.value = Object.fromEntries(
      preparedImport.unmatchedPlayers.map((player) => [player.uuid, '']),
    )
    importProgress.value = ''

    if (preparedImport.unmatchedPlayers.length === 0) {
      await finishPlayerMatching()
    }
  } catch (error) {
    importProgress.value = ''
    const message =
      error instanceof Error
        ? error.message
        : 'The data could not be imported. Please check the selected folders and try again.'

    if (pendingMatch.value) {
      matchError.value = message
    } else {
      importError.value = message
    }
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <main class="page">
    <section v-if="pendingMatch" class="content matching-content">
      <h1>Match player identities</h1>

      <p class="privacy-note">
        Matching is performed locally using the selected Minecraft data. No files or player names
        are uploaded. Names found in the logs are offered as suggestions; you can also enter a name
        manually.
      </p>

      <p class="matching-summary">
        {{
          pendingMatch.summary.playerCount - pendingMatch.unmatchedPlayers.length
        }} players were matched automatically.
        <template v-if="pendingMatch.unmatchedPlayers.length > 0">
          {{ pendingMatch.unmatchedPlayers.length }} UUID-based
          {{ pendingMatch.unmatchedPlayers.length === 1 ? 'player still needs' : 'players still need' }}
          a name assignment before analysis can continue.
        </template>
        <template v-else>
          All player UUIDs have been matched. Continue to generate the player pages.
        </template>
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
              max-length="32"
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
        {{ pendingMatch.availablePlayerNames.length }} distinct player names were found in the
        selected logs. Start typing to choose one, or enter a name that does not appear there.
      </p>
      <p v-else class="matching-hint">
        No player names could be extracted from the selected logs. Enter the names manually.
      </p>
      <p class="matching-hint">
        Each UUID must have a different name. The same name cannot safely identify multiple UUIDs.
      </p>

      <p v-if="importProgress" class="validation-progress" role="status" aria-live="polite">
        {{ importProgress }}
      </p>
      <p v-if="matchError" class="error" role="alert">
        {{ matchError }}
      </p>

      <div class="import-actions">
        <Button
          type="button"
          class="import-button"
          :disabled="importing || !canCompletePlayerMatching"
          :loading="matchingPlayers"
          @click="finishPlayerMatching"
        >
          Continue to analysis
        </Button>
      </div>
    </section>

    <section v-else class="content">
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

            <p
              v-if="validating.advancements"
              class="validation-progress"
              aria-live="polite"
            >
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

      <p v-if="importProgress" class="validation-progress" role="status" aria-live="polite">
        {{ importProgress }}
      </p>

      <p v-if="importResult" class="selected" role="status">
        Import and analysis complete. Stored {{ importResult.playerCount.toLocaleString() }}
        UUID-based players, {{ importResult.statisticsEntries.toLocaleString() }} statistic
        entries, {{ importResult.advancementEntries.toLocaleString() }} advancement and recipe
        entries, and {{ importResult.logEventCount.toLocaleString() }} login/logout events.
        Generated {{ importResult.generatedPageCount.toLocaleString() }} page datasets for
        {{ importResult.pagePlayerCount.toLocaleString() }} player identities.
      </p>

      <section v-if="importResult" class="recap-results">
        <h2>Generated player recaps</h2>
        <p class="recap-results-description">
          Each recap contains the four pages for one player. The data is compressed locally and
          stored directly in the link.
        </p>

        <p v-if="generatingRecapLinks" class="validation-progress" role="status">
          Compressing player data and creating recap links...
        </p>

        <p v-if="recapLinkError" class="error" role="alert">
          {{ recapLinkError }}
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
              <code v-if="recap.uuid">{{ recap.uuid }}</code>
              <span v-else>Log-only identity</span>
              <span class="recap-payload-size">
                Compressed payload: {{ formatPayloadSize(recap.payloadSizeBytes) }}
              </span>
            </div>

            <div class="recap-link-actions">
              <Button
                :href="recap.url"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open recap
              </Button>
              <Button
                type="button"
                color="secondary"
                @click="copyRecapLink(recap)"
              >
                {{ copiedRecapKey === recap.playerKey ? 'Copied' : 'Copy link' }}
              </Button>
            </div>
          </Container>
        </Container>

        <Button
          v-if="recapLinkError && recapLinks.length === 0"
          type="button"
          color="secondary"
          :loading="generatingRecapLinks"
          @click="generateRecapLinks(importResult.importId)"
        >
          Retry link generation
        </Button>
      </section>

      <p v-if="importError" class="error" role="alert">
        {{ importError }}
      </p>

      <div class="import-actions">
        <Button
          type="button"
          class="import-button"
          :disabled="
            importing ||
            matchingPlayers ||
            importResult !== null ||
            pendingMatch !== null ||
            selectedDirectories.statistics.length === 0 ||
            validating.statistics ||
            validating.advancements ||
            validating.logs
          "
          :loading="importing"
          @click="startImport"
        >
          {{ importResult ? 'Imported' : 'Import & Analyse' }}
        </Button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.matching-content {
  width: 100%;
}

.matching-summary {
  margin: 20px 0 12px;
}

.matching-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
}

.player-match-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 16px;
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

@media (max-width: 640px) {
  .player-match-row {
    align-items: stretch;
    flex-direction: column;
    gap: 12px;
  }

  .player-match-input {
    max-width: none;
  }
}

.recap-results {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 28px;
}

.recap-results-description {
  max-width: 760px;
}

.recap-link-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
}

.recap-link-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px;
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
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 640px) {
  .recap-link-row {
    align-items: stretch;
    flex-direction: column;
  }

  .recap-link-actions {
    width: 100%;
  }
}
</style>
