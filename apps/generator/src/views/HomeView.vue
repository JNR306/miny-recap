<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'

import {
  createPlayerRecapUrl,
  encodePlayerRecap,
} from '../../../../packages/encoding/src'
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

      const payload = await encodePlayerRecap(pages)

      generatedLinks.push({
        playerKey,
        name: overviewPage.data.player.name || overviewPage.data.player.uuid || 'Unknown player',
        uuid: overviewPage.data.player.uuid,
        url: createPlayerRecapUrl(payload, viewerBaseUrl),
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
    importProgress.value = 'Creating compressed recap links...'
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
            <label :for="`player-name-${player.uuid}`">Player name</label>
            <input
              :id="`player-name-${player.uuid}`"
              v-model="playerNameAssignments[player.uuid]"
              class="player-name-input"
              type="text"
              maxlength="32"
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
          Each link contains the complete overview, statistics, activity and achievements data for
          one player. The links are self-contained and can be opened without access to this import.
        </p>

        <p v-if="generatingRecapLinks" class="validation-progress" role="status">
          Compressing player data and creating recap links...
        </p>

        <p v-if="recapLinkError" class="error" role="alert">
          {{ recapLinkError }}
        </p>

        <div v-if="recapLinks.length > 0" class="recap-link-list">
          <div v-for="recap in recapLinks" :key="recap.playerKey" class="recap-link-row">
            <div class="recap-player-details">
              <strong>{{ recap.name }}</strong>
              <code v-if="recap.uuid">{{ recap.uuid }}</code>
              <span v-else>Log-only identity</span>
            </div>

            <div class="recap-link-actions">
              <a
                class="open-recap-link"
                :href="recap.url"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open recap
              </a>
              <Button
                type="button"
                color="secondary"
                class="copy-recap-button"
                @click="copyRecapLink(recap)"
              >
                {{ copiedRecapKey === recap.playerKey ? 'Copied' : 'Copy link' }}
              </Button>
            </div>
          </div>
        </div>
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

.player-match-label,
.player-match-input label {
  font-size: 0.85rem;
  font-weight: 600;
}

.player-match-input {
  flex: 1;
  max-width: 360px;
}

.player-name-input {
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border: 2px solid var(--color-border, #777);
  border-radius: 4px;
  background: var(--color-background, #fff);
  color: var(--color-text, #222);
  font: inherit;
}

.player-name-input:focus {
  outline: 2px solid currentColor;
  outline-offset: 2px;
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
  margin-top: 28px;
  width: 100%;
}

.recap-results h2 {
  margin-bottom: 8px;
}

.recap-results-description {
  margin-bottom: 16px;
  font-size: 0.92rem;
  opacity: 0.82;
}

.recap-link-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.recap-link-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border: 2px solid var(--color-border, #777);
  border-radius: 6px;
}

.recap-player-details {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 3px;
}

.recap-player-details code,
.recap-player-details span {
  overflow-wrap: anywhere;
  font-size: 0.82rem;
  opacity: 0.75;
}

.recap-link-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 10px;
}

.open-recap-link {
  font-weight: 600;
  text-decoration: underline;
}

@media (max-width: 640px) {
  .recap-link-row {
    align-items: stretch;
    flex-direction: column;
  }

  .recap-link-actions {
    justify-content: flex-start;
  }
}

</style>
