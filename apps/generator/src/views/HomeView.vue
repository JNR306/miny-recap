<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { Divider } from '@oreui-web/vue/divider'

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

function openDirectoryPicker(source: FolderType) {
  const inputs = {
    statistics: statisticsInput.value,
    logs: logsInput.value,
    advancements: advancementsInput.value,
  }

  inputs[source]?.click()
}

async function handleDirectoryChange(source: FolderType, event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''

  if (files.length === 0) return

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

          <Button
            type="button"
            class="select-button"
            :disabled="validating.statistics"
            @click="openDirectoryPicker('statistics')"
          >
            Select folder
          </Button>
        </Container>

        <Divider class="source-divider" />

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

          <Button
            type="button"
            class="select-button"
            :disabled="validating.advancements"
            @click="openDirectoryPicker('advancements')"
          >
            Select folder
          </Button>
        </Container>

        <Divider class="source-divider" />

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

          <Button
            type="button"
            class="select-button"
            :disabled="validating.logs"
            @click="openDirectoryPicker('logs')"
          >
            Select folder
          </Button>
        </Container>
      </Container>
    </section>
  </main>
</template>
