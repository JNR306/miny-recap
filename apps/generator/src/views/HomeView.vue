<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { Divider } from '@oreui-web/vue/divider'

type FolderType = 'statistics' | 'logs' | 'advancements'

const statisticsInput = ref<HTMLInputElement | null>(null)
const logsInput = ref<HTMLInputElement | null>(null)
const advancementsInput = ref<HTMLInputElement | null>(null)

const selectedDirectories = ref<Record<FolderType, File[]>>({
  statistics: [],
  logs: [],
  advancements: [],
})

const errors = ref<Record<FolderType, string>>({
  statistics: '',
  logs: '',
  advancements: '',
})

function openDirectoryPicker(source: FolderType) {
  const inputs = {
    statistics: statisticsInput.value,
    logs: logsInput.value,
    advancements: advancementsInput.value,
  }

  inputs[source]?.click()
}

function handleDirectoryChange(source: FolderType, event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''

  if (files.length === 0) return

  const isRelevantFile = {
    statistics: (file: File) => file.name.toLowerCase().endsWith('.json'),
    logs: (file: File) => /\.log(?:\.gz)?$/i.test(file.name),
    advancements: (file: File) => file.name.toLowerCase().endsWith('.json'),
  }

  const relevantFiles = files.filter(isRelevantFile[source])

  if (relevantFiles.length === 0) {
    const messages = {
      statistics: 'No statistics JSON files found in this folder.',
      logs: 'No log files found in this folder.',
      advancements: 'No advancement JSON files found in this folder.',
    }

    errors.value[source] = messages[source]
    return
  }

  selectedDirectories.value[source] = relevantFiles
  errors.value[source] = ''
}

function getFolderName(files: File[]) {
  const relativePath = files[0]?.webkitRelativePath
  return relativePath?.split('/')[0] || 'Selected folder'
}
</script>

<template>
  <main class="page">
    <section class="content">
      <h1>Select data folders</h1>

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

            <p v-if="selectedDirectories.statistics.length" class="selected">
              {{ getFolderName(selectedDirectories.statistics) }}
              · {{ selectedDirectories.statistics.length }} files
            </p>

            <p v-if="errors.statistics" class="error" role="alert">
              {{ errors.statistics }}
            </p>
          </div>

          <Button
            type="button"
            class="select-button"
            @click="openDirectoryPicker('statistics')"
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

            <p v-if="selectedDirectories.logs.length" class="selected">
              {{ getFolderName(selectedDirectories.logs) }}
              · {{ selectedDirectories.logs.length }} files
            </p>

            <p v-if="errors.logs" class="error" role="alert">
              {{ errors.logs }}
            </p>
          </div>

          <Button
            type="button"
            class="select-button"
            @click="openDirectoryPicker('logs')"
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

            <p v-if="selectedDirectories.advancements.length" class="selected">
              {{ getFolderName(selectedDirectories.advancements) }}
              · {{ selectedDirectories.advancements.length }} files
            </p>

            <p v-if="errors.advancements" class="error" role="alert">
              {{ errors.advancements }}
            </p>
          </div>

          <Button
            type="button"
            class="select-button"
            @click="openDirectoryPicker('advancements')"
          >
            Select folder
          </Button>
        </Container>
      </Container>
    </section>
  </main>
</template>
