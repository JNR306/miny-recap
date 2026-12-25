<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'

import {
  useGeneratorImportStore,
  type RecapLink,
} from '../stores/generator-import'

const router = useRouter()
const store = useGeneratorImportStore()

function formatPayloadSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  return `${(sizeBytes / 1024).toFixed(1)} KB`
}

async function copyRecapLink(recap: RecapLink) {
  await store.copyRecapLink(recap)
}

async function startNewImport() {
  store.startNewImport()
  await router.push({ name: 'home' })
}
</script>

<template>
  <main class="page">
    <section v-if="store.importResult" class="content results-content">
      <h1>Generated player stories</h1>
      <p class="privacy-note">
        Analysis is complete. Each link contains only the player's identity and four compact story
        highlights, not the complete statistics.
      </p>

      <p v-if="store.recapLinkNotice" class="validation-warning" role="status">
        {{ store.recapLinkNotice }}
      </p>

      <Container v-if="store.recapLinks.length > 0" variant="dark" class="recap-link-list">
        <Container
          v-for="recap in store.recapLinks"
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
              {{ store.copiedRecapKey === recap.playerKey ? 'Copied' : 'Copy link' }}
            </Button>
          </div>
        </Container>
      </Container>

      <p v-else-if="!store.recapLinkNotice" class="validation-progress">
        No player stories were generated.
      </p>

      <div class="results-summary">
        <span>{{ store.importResult.pagePlayerCount.toLocaleString() }} player identities analyzed</span>
        <span>{{ store.recapLinks.length.toLocaleString() }} shareable stories generated</span>
      </div>

      <div class="import-actions">
        <Button type="button" @click="startNewImport">New import</Button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.results-content {
  width: 100%;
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
  .recap-link-row {
    align-items: stretch;
    flex-direction: column;
  }

  .recap-link-actions {
    width: 100%;
  }
}
</style>
