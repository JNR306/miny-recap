<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Button } from '@oreui-web/vue/button'
import { Container } from '@oreui-web/vue/container'

import {
  decodePlayerRecap,
  type PlayerRecapPayload,
} from '../../../../packages/encoding/src'

const pageTabs = [
  { key: 'overview', label: 'Overview' },
  { key: 'statistics', label: 'Statistics' },
  { key: 'activity', label: 'Activity' },
  { key: 'achievements', label: 'Achievements' },
] as const

type RecapTab = (typeof pageTabs)[number]['key']

const recap = ref<PlayerRecapPayload | null>(null)
const activePage = ref<RecapTab>('overview')
const loading = ref(true)
const error = ref('')

const player = computed(() => {
  if (!recap.value) return null

  return {
    key: recap.value.p[0],
    uuid: recap.value.p[1],
    name: recap.value.p[2],
  }
})

const statistics = computed(() => {
  if (!recap.value) return []

  const page = recap.value.s

  return page.e.map(([categoryIndex, statisticIndex, value], index) => ({
    id: index,
    category: page.c[categoryIndex]!,
    statistic: page.n[statisticIndex]!,
    value,
  }))
})

const groupedStatistics = computed(() => {
  if (!recap.value) return []

  return recap.value.s.c.map((category) => ({
    category,
    entries: statistics.value.filter((entry) => entry.category === category),
  }))
})

const sessions = computed(() => {
  if (!recap.value) return []

  return recap.value.a.s.map(([joinedAt, leftAt, durationMs, isOpen], index) => ({
    id: index,
    joinedAt,
    leftAt,
    durationMs,
    isOpen: isOpen === 1,
  }))
})

const activityEvents = computed(() => {
  if (!recap.value) return []

  let previousTimestamp: number | null = null

  return recap.value.a.e.map(([timestampDelta, isLeave], index) => {
    let timestamp: number | null = null

    if (timestampDelta !== null) {
      timestamp = previousTimestamp === null
        ? timestampDelta
        : previousTimestamp + timestampDelta
      previousTimestamp = timestamp
    }

    return {
      id: index,
      timestamp,
      eventType: isLeave === 1 ? 'leave' : 'join',
    }
  })
})

const completedSessionCount = computed(
  () => sessions.value.filter((session) => !session.isOpen).length,
)

const lastActivityAt = computed(() => recap.value?.o[0] ?? null)

const overviewMetrics = computed(() => {
  if (!recap.value) return []

  return [
    { label: 'Playtime', value: formatPlaytime(recap.value.s.t) },
    { label: 'Sessions', value: formatNumber(sessions.value.length) },
    { label: 'Session time', value: formatDuration(recap.value.a.t) },
    { label: 'Longest session', value: formatDuration(recap.value.a.l) },
    { label: 'Advancements', value: formatNumber(recap.value.h.c.length) },
    { label: 'Recipes unlocked', value: formatNumber(recap.value.h.r.length) },
  ]
})

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value)
}

function formatDuration(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds)) return '—'

  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

function formatPlaytime(ticks: number | null): string {
  return ticks === null ? '—' : formatDuration(ticks * 50)
}

function formatDate(timestamp: number | null): string {
  if (timestamp === null || !Number.isFinite(timestamp)) return 'Unknown time'

  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return 'Unknown time'

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatIdentifier(value: string): string {
  const identifier = value.includes(':') ? value.slice(value.indexOf(':') + 1) : value

  return identifier
    .replace(/[_.-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

async function loadRecap() {
  loading.value = true
  error.value = ''

  try {
    recap.value = await decodePlayerRecap(window.location.hash)
    activePage.value = 'overview'
  } catch (loadError) {
    recap.value = null
    error.value = loadError instanceof Error
      ? loadError.message
      : 'The recap could not be opened.'
  } finally {
    loading.value = false
  }
}

function handleHashChange() {
  void loadRecap()
}

onMounted(() => {
  void loadRecap()
  window.addEventListener('hashchange', handleHashChange)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', handleHashChange)
})
</script>

<template>
  <main class="recap-page">
    <Container variant="dark" class="recap-shell">
      <div class="brand-row">
        <strong class="brand-name">MINY RECAP</strong>
        <span v-if="recap" class="generated-at">Generated {{ formatDate(recap.g) }}</span>
      </div>

      <Container v-if="loading" variant="light" class="state-panel">
        <h1>Opening player recap</h1>
        <p>Decoding the data contained in this link...</p>
      </Container>

      <Container v-else-if="!recap || !player" variant="light" class="state-panel">
        <h1>Recap unavailable</h1>
        <p>{{ error || 'The recap data is incomplete.' }}</p>
        <p>Make sure you opened the complete recap link.</p>
      </Container>

      <template v-else>
        <Container variant="light" class="player-heading">
          <span class="player-kicker">PLAYER RECAP</span>
          <h1>{{ player.name || player.uuid || 'Unknown player' }}</h1>
          <code v-if="player.uuid">{{ player.uuid }}</code>
        </Container>

        <nav class="page-navigation" aria-label="Player recap pages">
          <Button
            v-for="tab in pageTabs"
            :key="tab.key"
            type="button"
            :color="activePage === tab.key ? 'primary' : 'secondary'"
            @click="activePage = tab.key"
          >
            {{ tab.label }}
          </Button>
        </nav>

        <section v-if="activePage === 'overview'" class="page-content">
          <div class="section-heading">
            <h2>Overview</h2>
            <p>A summary of this player's activity and progress.</p>
          </div>

          <div class="metric-grid">
            <Container
              v-for="metric in overviewMetrics"
              :key="metric.label"
              variant="light"
              class="metric-card"
            >
              <span>{{ metric.label }}</span>
              <strong>{{ metric.value }}</strong>
            </Container>
          </div>

          <Container variant="light" class="detail-panel">
            <span>Last activity</span>
            <strong>{{ formatDate(lastActivityAt) }}</strong>
          </Container>
        </section>

        <section v-else-if="activePage === 'statistics'" class="page-content">
          <div class="section-heading">
            <h2>Statistics</h2>
            <p>{{ formatNumber(statistics.length) }} recorded statistic entries.</p>
          </div>

          <div class="metric-grid compact-grid">
            <Container variant="light" class="metric-card">
              <span>Blocks mined</span>
              <strong>{{ formatNumber(recap.s.m) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Categories</span>
              <strong>{{ formatNumber(recap.s.c.length) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Playtime</span>
              <strong>{{ formatPlaytime(recap.s.t) }}</strong>
            </Container>
          </div>

          <div class="data-section-list">
            <Container
              v-for="group in groupedStatistics"
              :key="group.category"
              variant="light"
              class="data-panel"
            >
              <h3>{{ formatIdentifier(group.category) }}</h3>
              <div class="entry-list">
                <div
                  v-for="entry in group.entries"
                  :key="entry.id"
                  class="entry-row"
                >
                  <span>{{ formatIdentifier(entry.statistic) }}</span>
                  <strong>{{ formatNumber(entry.value) }}</strong>
                </div>
              </div>
            </Container>
          </div>
        </section>

        <section v-else-if="activePage === 'activity'" class="page-content">
          <div class="section-heading">
            <h2>Activity</h2>
            <p>Sessions and recorded login or logout events.</p>
          </div>

          <div class="metric-grid compact-grid">
            <Container variant="light" class="metric-card">
              <span>Total sessions</span>
              <strong>{{ formatNumber(sessions.length) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Completed sessions</span>
              <strong>{{ formatNumber(completedSessionCount) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Total session time</span>
              <strong>{{ formatDuration(recap.a.t) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Average session</span>
              <strong>{{ formatDuration(recap.a.v) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Longest session</span>
              <strong>{{ formatDuration(recap.a.l) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Unmatched logout events</span>
              <strong>{{ formatNumber(recap.a.u) }}</strong>
            </Container>
          </div>

          <div class="data-section-list">
            <Container variant="light" class="data-panel">
              <h3>Sessions</h3>
              <div v-if="sessions.length" class="entry-list">
                <div v-for="session in sessions" :key="session.id" class="entry-row">
                  <div class="entry-details">
                    <strong>{{ formatDate(session.joinedAt) }}</strong>
                    <span>{{ session.isOpen ? 'Session still open' : formatDate(session.leftAt) }}</span>
                  </div>
                  <strong>{{ formatDuration(session.durationMs) }}</strong>
                </div>
              </div>
              <p v-else>No sessions were recorded.</p>
            </Container>

            <Container variant="light" class="data-panel">
              <h3>Login and logout events</h3>
              <div v-if="activityEvents.length" class="entry-list">
                <div v-for="event in activityEvents" :key="event.id" class="entry-row">
                  <div class="entry-details">
                    <strong>{{ event.eventType === 'join' ? 'Joined server' : 'Left server' }}</strong>
                    <span>{{ formatDate(event.timestamp) }}</span>
                  </div>
                  <span>{{ event.eventType === 'join' ? 'Join' : 'Leave' }}</span>
                </div>
              </div>
              <p v-else>No login or logout events were recorded.</p>
            </Container>
          </div>
        </section>

        <section v-else class="page-content">
          <div class="section-heading">
            <h2>Achievements</h2>
            <p>Advancement progress and unlocked recipes.</p>
          </div>

          <div class="metric-grid compact-grid">
            <Container variant="light" class="metric-card">
              <span>Completed advancements</span>
              <strong>{{ formatNumber(recap.h.c.length) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Total advancements</span>
              <strong>{{ formatNumber(recap.h.t) }}</strong>
            </Container>
            <Container variant="light" class="metric-card">
              <span>Unlocked recipes</span>
              <strong>{{ formatNumber(recap.h.r.length) }}</strong>
            </Container>
          </div>

          <div class="data-section-list">
            <Container variant="light" class="data-panel">
              <h3>Completed advancements</h3>
              <div class="entry-list">
                <div v-for="advancement in recap.h.c" :key="advancement" class="entry-row">
                  <span>{{ formatIdentifier(advancement) }}</span>
                  <strong>Completed</strong>
                </div>
              </div>
            </Container>

            <Container variant="light" class="data-panel">
              <h3>Incomplete advancements</h3>
              <div v-if="recap.h.i.length" class="entry-list">
                <div v-for="advancement in recap.h.i" :key="advancement" class="entry-row">
                  <span>{{ formatIdentifier(advancement) }}</span>
                  <strong>In progress</strong>
                </div>
              </div>
              <p v-else>All recorded advancements are complete.</p>
            </Container>

            <Container variant="light" class="data-panel">
              <h3>Unlocked recipes</h3>
              <div v-if="recap.h.r.length" class="entry-list">
                <div v-for="recipe in recap.h.r" :key="recipe" class="entry-row">
                  <span>{{ formatIdentifier(recipe) }}</span>
                  <strong>Unlocked</strong>
                </div>
              </div>
              <p v-else>No recipes were recorded.</p>
            </Container>
          </div>
        </section>
      </template>

      <footer class="recap-footer">Generated with Miny-Recap</footer>
    </Container>
  </main>
</template>

<style scoped>
.recap-page {
  width: min(100% - 32px, 1100px);
  margin: 0 auto;
  padding: 32px 0;
}

.recap-shell {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 24px;
}

.brand-row,
.player-heading,
.page-navigation,
.metric-grid,
.detail-panel,
.entry-row,
.entry-details,
.recap-footer {
  display: flex;
}

.brand-row,
.detail-panel,
.entry-row {
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand-name {
  letter-spacing: 0.12em;
}

.generated-at,
.player-heading code {
  font-size: 0.85rem;
}

.player-heading {
  flex-direction: column;
  gap: 8px;
  padding: 20px;
}

.player-heading h1 {
  font-family: var(--ore-font-display);
  font-size: clamp(1.8rem, 5vw, 3rem);
  overflow-wrap: anywhere;
}

.player-kicker {
  font-size: 0.8rem;
  letter-spacing: 0.12em;
}

.page-navigation {
  flex-wrap: wrap;
  gap: 8px;
}

.page-content {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.section-heading {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.section-heading h2 {
  font-family: var(--ore-font-display);
  font-size: 1.6rem;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.compact-grid {
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
}

.metric-card {
  display: flex;
  min-width: 0;
  min-height: 100px;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  padding: 14px;
}

.metric-card strong {
  font-size: 1.35rem;
  overflow-wrap: anywhere;
}

.detail-panel {
  padding: 16px;
}

.data-section-list,
.entry-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.data-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
}

.data-panel h3 {
  font-size: 1.05rem;
}

.entry-row {
  padding: 8px 0;
}

.entry-row + .entry-row {
  border-top: 2px solid var(--ore-container-divider, currentColor);
}

.entry-row > span,
.entry-row strong {
  min-width: 0;
  overflow-wrap: anywhere;
}

.entry-row > strong {
  flex-shrink: 0;
}

.entry-details {
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.state-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 24px;
}

.recap-footer {
  justify-content: flex-end;
  font-size: 0.8rem;
}

@media (max-width: 640px) {
  .recap-page {
    width: min(100% - 20px, 1100px);
    padding: 10px 0;
  }

  .recap-shell {
    padding: 14px;
  }

  .metric-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 400px) {
  .metric-grid {
    grid-template-columns: 1fr;
  }
}
</style>
