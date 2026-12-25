<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'
import { Textfield } from '@oreui-web/vue/textfield'

import { useGeneratorImportStore } from '../stores/generator-import'

const router = useRouter()
const store = useGeneratorImportStore()

async function continueMatching() {
  if (!store.canCompletePlayerMatching) return

  await router.push({ name: 'progress' })
  const completed = await store.continuePlayerMatching()

  if (completed) {
    await router.push({ name: 'results' })
  }
}

async function backToFolders() {
  store.startNewImport()
  await router.push({ name: 'home' })
}
</script>

<template>
  <main class="page">
    <section v-if="store.pendingMatch" class="content matching-content">
      <h1>Match player identities</h1>

      <p class="privacy-note">
        Some player UUIDs could not be matched automatically. Select a detected name or enter the
        correct name manually. Matching stays local in your browser.
      </p>

      <p class="matching-summary">
        {{ store.pendingMatch.summary.playerCount - store.pendingMatch.unmatchedPlayers.length }} players
        were matched automatically. {{ store.pendingMatch.unmatchedPlayers.length }} UUID-based
        {{ store.pendingMatch.unmatchedPlayers.length === 1 ? 'player needs' : 'players need' }} a name
        assignment before analysis can continue.
      </p>

      <Container variant="dark" class="matching-panel">
        <Container
          v-for="player in store.pendingMatch.unmatchedPlayers"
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
              v-model="store.playerNameAssignments[player.uuid]"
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
          v-for="name in store.pendingMatch.availablePlayerNames"
          :key="name.toLocaleLowerCase('en-US')"
          :value="name"
        />
      </datalist>

      <p v-if="store.pendingMatch.availablePlayerNames.length > 0" class="matching-hint">
        {{ store.pendingMatch.availablePlayerNames.length }} distinct names were found in the selected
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
          :disabled="!store.canCompletePlayerMatching || store.matchingPlayers"
          @click="continueMatching"
        >
          Continue
        </Button>
        <Button type="button" color="secondary" @click="backToFolders">
          Back to folders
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

@media (max-width: 640px) {
  .player-match-row {
    align-items: stretch;
    flex-direction: column;
  }

  .player-match-input {
    max-width: none;
  }

  .import-actions {
    justify-content: stretch;
    flex-wrap: wrap;
  }

  .import-button {
    width: 100%;
  }
}
</style>
