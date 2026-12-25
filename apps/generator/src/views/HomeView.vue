<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'

import {
  importMinecraftData,
  type LocalImportSummary,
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
const importProgress = ref('')
const importError = ref('')
const importResult = ref<LocalImportSummary | null>(null)

function clearImportState() {
  importProgress.value = ''
  importError.value = ''
  importResult.value = null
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
  importResult.value = null

  try {
    importResult.value = await importMinecraftData(
      {
        statistics: selectedDirectories.value.statistics,
        advancements: selectedDirectories.value.advancements,
        logs: selectedDirectories.value.logs,
      },
      (progress) => {
        importProgress.value = progress.message
      },
    )

    importProgress.value = ''
  } catch (error) {
    importProgress.value = ''

    importError.value =
      error instanceof Error
        ? error.message
        : 'The data could not be imported. Please check the selected folders and try again.'
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <main class="page">
    <section class="content">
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
              :disabled="validating.statistics || importing"
              @click="openDirectoryPicker('statistics')"
            >
              {{ selectedDirectories.statistics.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>

            <Button
              v-if="selectedDirectories.statistics.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="importing"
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
              :disabled="validating.advancements || importing"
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
              :disabled="importing"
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
              :disabled="validating.logs || importing"
              @click="openDirectoryPicker('logs')"
            >
              {{ selectedDirectories.logs.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>

            <Button
              v-if="selectedDirectories.logs.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="importing"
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
        Import complete. Stored {{ importResult.playerCount.toLocaleString() }} UUID-based
        players, {{ importResult.statisticsEntries.toLocaleString() }} statistic entries,
        {{ importResult.advancementEntries.toLocaleString() }} advancement and recipe entries,
        and {{ importResult.logEventCount.toLocaleString() }} login/logout events.
        Generated {{ importResult.generatedPageCount.toLocaleString() }} page datasets for
        {{ importResult.pagePlayerCount.toLocaleString() }} player identities.
      </p>

      <p v-if="importError" class="error" role="alert">
        {{ importError }}
      </p>

      <div class="import-actions">
        <Button
          type="button"
          class="import-button"
          :disabled="
            importing ||
            importResult !== null ||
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
