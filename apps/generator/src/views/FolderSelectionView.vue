<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'

import {
  useGeneratorImportStore,
  type FolderType,
} from '../stores/generator-import'

const router = useRouter()
const store = useGeneratorImportStore()
const startingImport = ref(false)

const statisticsInput = ref<HTMLInputElement | null>(null)
const logsInput = ref<HTMLInputElement | null>(null)
const advancementsInput = ref<HTMLInputElement | null>(null)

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
  await store.handleDirectoryChange(source, files)
}

function removeDirectory(source: FolderType) {
  store.removeDirectory(source)
}

async function startImport() {
  if (
    startingImport.value ||
    store.selectedDirectories.statistics.length === 0 ||
    Object.values(store.validating).some(Boolean)
  ) {
    return
  }

  startingImport.value = true

  try {
    store.prepareImport()
    await router.push({ name: 'progress' })

    const outcome = await store.startImport()

    if (outcome === 'matching') {
      await router.push({ name: 'matching' })
    } else if (outcome === 'results') {
      await router.push({ name: 'results' })
    }
  } finally {
    startingImport.value = false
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

            <p v-if="store.validating.statistics" class="validation-progress" aria-live="polite">
              Checking folder structure and files...
            </p>
            <p v-else-if="store.validationSummaries.statistics" class="selected">
              {{ store.validationSummaries.statistics }}
            </p>
            <p v-if="store.warnings.statistics" class="validation-warning" role="status">
              {{ store.warnings.statistics }}
            </p>
            <p v-if="store.errors.statistics" class="error" role="alert">
              {{ store.errors.statistics }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="store.validating.statistics || store.importing || store.matchingPlayers"
              @click="openDirectoryPicker('statistics')"
            >
              {{ store.selectedDirectories.statistics.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>
            <Button
              v-if="store.selectedDirectories.statistics.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="store.importing || store.matchingPlayers"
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

            <p v-if="store.validating.advancements" class="validation-progress" aria-live="polite">
              Checking folder structure and files...
            </p>
            <p v-else-if="store.validationSummaries.advancements" class="selected">
              {{ store.validationSummaries.advancements }}
            </p>
            <p v-if="store.warnings.advancements" class="validation-warning" role="status">
              {{ store.warnings.advancements }}
            </p>
            <p v-if="store.errors.advancements" class="error" role="alert">
              {{ store.errors.advancements }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="store.validating.advancements || store.importing || store.matchingPlayers"
              @click="openDirectoryPicker('advancements')"
            >
              {{ store.selectedDirectories.advancements.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>
            <Button
              v-if="store.selectedDirectories.advancements.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="store.importing || store.matchingPlayers"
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

            <p v-if="store.validating.logs" class="validation-progress" aria-live="polite">
              Checking folder structure and log files...
            </p>
            <p v-else-if="store.validationSummaries.logs" class="selected">
              {{ store.validationSummaries.logs }}
            </p>
            <p v-if="store.warnings.logs" class="validation-warning" role="status">
              {{ store.warnings.logs }}
            </p>
            <p v-if="store.errors.logs" class="error" role="alert">
              {{ store.errors.logs }}
            </p>
          </div>

          <div class="source-actions">
            <Button
              type="button"
              class="select-button"
              :disabled="store.validating.logs || store.importing || store.matchingPlayers"
              @click="openDirectoryPicker('logs')"
            >
              {{ store.selectedDirectories.logs.length > 0 ? 'Change folder' : 'Select folder' }}
            </Button>
            <Button
              v-if="store.selectedDirectories.logs.length > 0"
              type="button"
              color="secondary"
              class="remove-button"
              :disabled="store.importing || store.matchingPlayers"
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
            startingImport ||
            store.importing ||
            store.matchingPlayers ||
            store.selectedDirectories.statistics.length === 0 ||
            store.validating.statistics ||
            store.validating.advancements ||
            store.validating.logs
          "
          @click="startImport"
        >
          Import &amp; Analyse
        </Button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.selection-panel {
  width: 100%;
  --ore-container-padding: 18px;
  --ore-container-gap: 0;
}

.source-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 24px;
  --ore-container-padding: 20px 24px;
  --ore-container-gap: 0;
}

.source-details {
  min-width: 0;
}

.source-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 8px;
}

.source-name {
  font-size: 18px;
  line-height: 1.4;
}

.optional-label {
  display: inline-block;
  padding: 3px 7px;
  border: 2px solid var(--ore-color-neutral-border);
  background: var(--ore-color-neutral-surface-sunken);
  color: var(--ore-color-neutral-text-dim);
  font-size: 11px;
  line-height: 1.3;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.source-path {
  color: var(--ore-color-neutral-text-dim);
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.source-path code {
  color: var(--ore-color-neutral-text);
  font-family: var(--ore-font-body);
  font-size: 1em;
}

.directory-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.source-actions {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  flex-shrink: 0;
}

.select-button,
.remove-button {
  width: 100%;
  min-width: 148px;
}

.selected {
  margin: 10px 0 0;
  color: var(--ore-color-success-foreground);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

@media (max-width: 540px) {
  .selection-panel {
    --ore-container-padding: 12px;
  }

  .source-panel {
    grid-template-columns: 1fr;
    gap: 16px;
    --ore-container-padding: 16px;
  }

  .source-actions {
    justify-self: start;
    width: 100%;
    max-width: 180px;
  }

  .select-button,
  .remove-button {
    min-width: 136px;
  }

  .import-actions {
    justify-content: stretch;
  }

  .import-button {
    width: 100%;
  }
}
</style>
