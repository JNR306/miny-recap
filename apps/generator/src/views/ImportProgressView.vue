<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { ProgressBar } from '@oreui-web/vue/progress-bar'

import {
  useGeneratorImportStore,
  type ProgressOutcome,
} from '../stores/generator-import'

const router = useRouter()
const store = useGeneratorImportStore()

async function navigateForOutcome(outcome: ProgressOutcome) {
  if (outcome === 'matching') {
    await router.push({ name: 'matching' })
  } else if (outcome === 'results') {
    await router.push({ name: 'results' })
  }
}

async function retry() {
  const outcome = await store.retryProgress()
  await navigateForOutcome(outcome)
}

async function backToFolders() {
  store.startNewImport()
  await router.push({ name: 'home' })
}
</script>

<template>
  <main class="page">
    <section class="content progress-content" aria-live="polite">
      <h1>{{ store.progressHeading }}</h1>
      <p class="privacy-note">
        Your Minecraft data is being processed locally in this browser. Nothing is uploaded.
      </p>

      <Container variant="dark" class="progress-panel">
        <div class="import-progress-track">
          <ProgressBar
            class="import-progress-bar"
            :value="store.progressPercent"
            :max="100"
            variant="plain"
            aria-label="Import progress"
          />
        </div>
        <p class="progress-message">{{ store.progressMessage }}</p>
        <p v-if="store.progressError" class="error" role="alert">
          {{ store.progressError }}
        </p>

        <div v-if="store.progressError" class="progress-actions">
          <Button type="button" @click="retry">Try again</Button>
          <Button type="button" color="secondary" @click="backToFolders">
            Back to folders
          </Button>
        </div>
      </Container>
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
</style>
