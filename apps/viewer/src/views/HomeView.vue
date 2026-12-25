<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import {
  decodePlayerRecap,
  type PlayerRecapPayload,
  type PlayerRecapPage,
} from '../../../../packages/encoding/src'
import type {
  PlayerActivityPageData,
  PlayerAchievementsPageData,
  PlayerOverviewPageData,
  PlayerPageType,
  PlayerStatisticsPageData,
} from '../../../../packages/schemas/src/pages'

const pageTabs: Array<{ type: PlayerPageType; label: string }> = [
  { type: 'player-overview', label: 'Overview' },
  { type: 'player-statistics', label: 'Statistics' },
  { type: 'player-activity', label: 'Activity' },
  { type: 'player-achievements', label: 'Achievements' },
]

const recap = ref<PlayerRecapPayload | null>(null)
const activePage = ref<PlayerPageType>('player-overview')
const loading = ref(true)
const error = ref('')

const overviewPage = computed<PlayerOverviewPageData | null>(() => {
  const page = recap.value?.pages.find((item) => item.type === 'player-overview')
  return page?.type === 'player-overview' ? page.data : null
})

const statisticsPage = computed<PlayerStatisticsPageData | null>(() => {
  const page = recap.value?.pages.find((item) => item.type === 'player-statistics')
  return page?.type === 'player-statistics' ? page.data : null
})

const activityPage = computed<PlayerActivityPageData | null>(() => {
  const page = recap.value?.pages.find((item) => item.type === 'player-activity')
  return page?.type === 'player-activity' ? page.data : null
})

const achievementsPage = computed<PlayerAchievementsPageData | null>(() => {
  const page = recap.value?.pages.find((item) => item.type === 'player-achievements')
  return page?.type === 'player-achievements' ? page.data : null
})

const currentPage = computed<PlayerRecapPage | null>(() => {
  return recap.value?.pages.find((page) => page.type === activePage.value) ?? null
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

function getStatisticsForCategory(category: string) {
  return statisticsPage.value?.statistics.filter((statistic) => statistic.category === category) ?? []
}

function selectPage(pageType: PlayerPageType) {
  activePage.value = pageType
}

async function loadRecap() {
  loading.value = true
  error.value = ''

  try {
    recap.value = await decodePlayerRecap(window.location.hash)
    activePage.value = 'player-overview'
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
  <main class="recap-shell">
    <div v-if="loading" class="state-panel">
      <span class="eyebrow">MINY RECAP</span>
      <h1>Opening player recap</h1>
      <p>Decoding the data contained in this link...</p>
    </div>

    <div v-else-if="!recap" class="state-panel error-panel">
      <span class="eyebrow">MINY RECAP</span>
      <h1>Recap unavailable</h1>
      <p>{{ error }}</p>
      <p class="state-hint">
        Make sure you opened the complete recap link. The player data is stored in the URL itself.
      </p>
    </div>

    <template v-else>
      <header class="recap-header">
        <div class="brand-row">
          <span class="brand-mark">M</span>
          <span class="eyebrow">MINY RECAP</span>
        </div>

        <div class="player-heading">
          <div>
            <p class="eyebrow">PLAYER RECAP</p>
            <h1>{{ overviewPage?.player.name || overviewPage?.player.uuid || 'Unknown player' }}</h1>
            <p v-if="overviewPage?.player.uuid" class="player-uuid">
              {{ overviewPage.player.uuid }}
            </p>
          </div>
          <p class="generated-at">
            Generated {{ formatDate(recap.generatedAt) }}
          </p>
        </div>
      </header>

      <nav class="page-navigation" aria-label="Player recap pages">
        <button
          v-for="tab in pageTabs"
          :key="tab.type"
          type="button"
          :class="['page-tab', { active: activePage === tab.type }]"
          :aria-current="activePage === tab.type ? 'page' : undefined"
          @click="selectPage(tab.type)"
        >
          {{ tab.label }}
        </button>
      </nav>

      <section v-if="activePage === 'player-overview' && overviewPage" class="page-content">
        <div class="section-heading">
          <p class="eyebrow">YOUR TIME IN THE WORLD</p>
          <h2>Overview</h2>
          <p>A summary of this player's activity and progress.</p>
        </div>

        <div class="metric-grid">
          <article class="metric-card metric-primary">
            <span>Playtime</span>
            <strong>{{ formatPlaytime(overviewPage.playTimeTicks) }}</strong>
          </article>
          <article class="metric-card">
            <span>Sessions</span>
            <strong>{{ formatNumber(overviewPage.sessionCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Session time</span>
            <strong>{{ formatDuration(overviewPage.totalSessionDurationMs) }}</strong>
          </article>
          <article class="metric-card">
            <span>Longest session</span>
            <strong>{{ formatDuration(overviewPage.longestSessionDurationMs) }}</strong>
          </article>
          <article class="metric-card">
            <span>Advancements</span>
            <strong>{{ formatNumber(overviewPage.completedAdvancementCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Recipes unlocked</span>
            <strong>{{ formatNumber(overviewPage.unlockedRecipeCount) }}</strong>
          </article>
        </div>

        <article class="detail-card last-activity-card">
          <span class="detail-label">Last activity</span>
          <strong>{{ formatDate(overviewPage.lastActivityAt) }}</strong>
        </article>
      </section>

      <section v-else-if="activePage === 'player-statistics' && statisticsPage" class="page-content">
        <div class="section-heading">
          <p class="eyebrow">EVERY BLOCK, ITEM AND ACTION</p>
          <h2>Statistics</h2>
          <p>{{ formatNumber(statisticsPage.totalStatisticEntries) }} recorded statistic entries.</p>
        </div>

        <div class="metric-grid compact-grid">
          <article class="metric-card">
            <span>Blocks mined</span>
            <strong>{{ formatNumber(statisticsPage.minedBlocks) }}</strong>
          </article>
          <article class="metric-card">
            <span>Categories</span>
            <strong>{{ formatNumber(statisticsPage.categories.length) }}</strong>
          </article>
          <article class="metric-card">
            <span>Playtime</span>
            <strong>{{ formatPlaytime(statisticsPage.playTimeTicks) }}</strong>
          </article>
        </div>

        <div class="data-section-list">
          <article
            v-for="category in statisticsPage.categories"
            :key="category"
            class="data-card"
          >
            <h3>{{ formatIdentifier(category) }}</h3>
            <div class="statistic-list">
              <div
                v-for="statistic in getStatisticsForCategory(category)"
                :key="statistic.id"
                class="statistic-row"
              >
                <span>{{ formatIdentifier(statistic.statistic) }}</span>
                <strong>{{ formatNumber(statistic.value) }}</strong>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section v-else-if="activePage === 'player-activity' && activityPage" class="page-content">
        <div class="section-heading">
          <p class="eyebrow">TIME SPENT ON THE SERVER</p>
          <h2>Activity</h2>
          <p>Sessions and recorded login or logout events.</p>
        </div>

        <div class="metric-grid compact-grid">
          <article class="metric-card">
            <span>Total sessions</span>
            <strong>{{ formatNumber(activityPage.sessionCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Completed sessions</span>
            <strong>{{ formatNumber(activityPage.completedSessionCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Total session time</span>
            <strong>{{ formatDuration(activityPage.totalSessionDurationMs) }}</strong>
          </article>
          <article class="metric-card">
            <span>Average session</span>
            <strong>{{ formatDuration(activityPage.averageSessionDurationMs) }}</strong>
          </article>
          <article class="metric-card">
            <span>Longest session</span>
            <strong>{{ formatDuration(activityPage.longestSessionDurationMs) }}</strong>
          </article>
          <article class="metric-card">
            <span>Unmatched logout events</span>
            <strong>{{ formatNumber(activityPage.unmatchedLogoutCount) }}</strong>
          </article>
        </div>

        <div class="data-section-list">
          <article class="data-card">
            <div class="card-heading-row">
              <h3>Sessions</h3>
              <span class="count-label">{{ formatNumber(activityPage.sessions.length) }}</span>
            </div>
            <div v-if="activityPage.sessions.length" class="activity-list">
              <div v-for="session in activityPage.sessions" :key="session.id" class="activity-row">
                <div class="activity-main">
                  <strong>{{ formatDate(session.joinedAt) }}</strong>
                  <span>{{ session.status === 'open' ? 'Session still open' : formatDate(session.leftAt) }}</span>
                </div>
                <span class="activity-value">{{ formatDuration(session.durationMs) }}</span>
              </div>
            </div>
            <p v-else class="empty-note">No sessions were recorded.</p>
          </article>

          <article class="data-card">
            <div class="card-heading-row">
              <h3>Login and logout events</h3>
              <span class="count-label">{{ formatNumber(activityPage.logEvents.length) }}</span>
            </div>
            <div v-if="activityPage.logEvents.length" class="activity-list">
              <div v-for="event in activityPage.logEvents" :key="event.id" class="activity-row event-row">
                <div class="activity-main">
                  <strong>{{ event.eventType === 'join' ? 'Joined server' : 'Left server' }}</strong>
                  <span>{{ formatDate(event.timestamp) }}</span>
                  <small>{{ event.message }}</small>
                </div>
                <span :class="['event-type', event.eventType]">
                  {{ event.eventType === 'join' ? 'Join' : 'Leave' }}
                </span>
              </div>
            </div>
            <p v-else class="empty-note">No login or logout events were recorded.</p>
          </article>
        </div>
      </section>

      <section v-else-if="activePage === 'player-achievements' && achievementsPage" class="page-content">
        <div class="section-heading">
          <p class="eyebrow">PROGRESS AND DISCOVERIES</p>
          <h2>Achievements</h2>
          <p>Advancement progress and unlocked recipes.</p>
        </div>

        <div class="metric-grid compact-grid">
          <article class="metric-card">
            <span>Completed advancements</span>
            <strong>{{ formatNumber(achievementsPage.completedAdvancementCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Total advancements</span>
            <strong>{{ formatNumber(achievementsPage.totalAdvancementCount) }}</strong>
          </article>
          <article class="metric-card">
            <span>Unlocked recipes</span>
            <strong>{{ formatNumber(achievementsPage.unlockedRecipeCount) }}</strong>
          </article>
        </div>

        <div class="data-section-list">
          <article class="data-card">
            <div class="card-heading-row">
              <h3>Completed advancements</h3>
              <span class="count-label">{{ formatNumber(achievementsPage.completedAdvancements.length) }}</span>
            </div>
            <div class="item-list">
              <div v-for="advancement in achievementsPage.completedAdvancements" :key="advancement.id" class="item-row">
                <span>{{ formatIdentifier(advancement.advancement) }}</span>
                <span class="completion-mark">Completed</span>
              </div>
            </div>
          </article>

          <article class="data-card">
            <div class="card-heading-row">
              <h3>Incomplete advancements</h3>
              <span class="count-label">{{ formatNumber(achievementsPage.incompleteAdvancements.length) }}</span>
            </div>
            <div v-if="achievementsPage.incompleteAdvancements.length" class="item-list">
              <div v-for="advancement in achievementsPage.incompleteAdvancements" :key="advancement.id" class="item-row">
                <span>{{ formatIdentifier(advancement.advancement) }}</span>
                <span class="muted-mark">In progress</span>
              </div>
            </div>
            <p v-else class="empty-note">All recorded advancements are complete.</p>
          </article>

          <article class="data-card">
            <div class="card-heading-row">
              <h3>Unlocked recipes</h3>
              <span class="count-label">{{ formatNumber(achievementsPage.unlockedRecipes.length) }}</span>
            </div>
            <div v-if="achievementsPage.unlockedRecipes.length" class="item-list">
              <div v-for="recipe in achievementsPage.unlockedRecipes" :key="recipe.id" class="item-row">
                <span>{{ formatIdentifier(recipe.advancement) }}</span>
                <span class="completion-mark">Unlocked</span>
              </div>
            </div>
            <p v-else class="empty-note">No recipes were recorded.</p>
          </article>
        </div>
      </section>

      <p v-if="!currentPage" class="state-hint missing-page">
        The selected page is not available in this recap.
      </p>

      <footer class="recap-footer">
        <span>Generated with Miny-Recap</span>
        <span>All recap data is contained in this link.</span>
      </footer>
    </template>
  </main>
</template>

<style scoped>
.recap-shell {
  width: min(100% - 40px, 1080px);
  margin: 0 auto;
  padding: 48px 0 36px;
}

.recap-header {
  margin-bottom: 30px;
}

.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 44px;
}

.brand-mark {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 8px;
  background: #c5f36b;
  color: #14180d;
  font-size: 15px;
  font-weight: 800;
}

.eyebrow {
  color: #a4b18e;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.player-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
}

.player-heading h1 {
  margin-top: 8px;
  color: #f2f4ed;
  font-size: clamp(2.2rem, 6vw, 4rem);
  font-weight: 750;
  letter-spacing: -0.055em;
  line-height: 1.05;
  overflow-wrap: anywhere;
}

.player-uuid,
.generated-at {
  margin-top: 12px;
  color: #90998b;
  font-size: 0.82rem;
  overflow-wrap: anywhere;
}

.page-navigation {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 12px;
  border-bottom: 1px solid #30372d;
}

.page-tab {
  flex: 0 0 auto;
  padding: 11px 16px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: #a5ad9e;
  cursor: pointer;
  font: inherit;
  font-size: 0.92rem;
  transition: background 150ms ease, color 150ms ease;
}

.page-tab:hover {
  background: #1c231b;
  color: #f2f4ed;
}

.page-tab.active {
  border-color: #3b4930;
  background: #26321e;
  color: #d3f59d;
}

.page-content {
  padding-top: 34px;
}

.section-heading {
  margin-bottom: 22px;
}

.section-heading h2 {
  margin-top: 7px;
  color: #f2f4ed;
  font-size: 1.8rem;
  font-weight: 700;
  letter-spacing: -0.035em;
}

.section-heading > p:last-child {
  margin-top: 6px;
  color: #9da696;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.metric-card,
.detail-card,
.data-card {
  border: 1px solid #30372d;
  border-radius: 12px;
  background: #151a14;
}

.metric-card {
  display: flex;
  min-height: 116px;
  flex-direction: column;
  justify-content: space-between;
  gap: 16px;
  padding: 18px;
}

.metric-card span,
.detail-label {
  color: #9ca594;
  font-size: 0.85rem;
}

.metric-card strong {
  color: #f0f3e9;
  font-size: clamp(1.35rem, 2.5vw, 1.9rem);
  font-weight: 700;
  letter-spacing: -0.04em;
  overflow-wrap: anywhere;
}

.metric-primary {
  border-color: #586d3e;
  background: linear-gradient(140deg, #25351d, #182017);
}

.metric-primary strong {
  color: #d6f5a1;
}

.last-activity-card {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  margin-top: 12px;
  padding: 18px;
}

.last-activity-card strong {
  color: #e7ebdf;
  font-weight: 600;
}

.compact-grid {
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  margin-bottom: 18px;
}

.data-section-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.data-card {
  padding: 20px;
}

.data-card h3 {
  color: #eaf0e2;
  font-size: 1.05rem;
  font-weight: 650;
}

.card-heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
}

.count-label {
  color: #9eaa8e;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}

.statistic-list,
.activity-list,
.item-list {
  display: flex;
  flex-direction: column;
}

.statistic-row,
.activity-row,
.item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 11px 0;
  border-top: 1px solid #2a3128;
}

.statistic-row span,
.item-row > span:first-child {
  color: #c7cec0;
  overflow-wrap: anywhere;
}

.statistic-row strong,
.activity-value {
  flex-shrink: 0;
  color: #e5ebdc;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
}

.activity-main {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.activity-main strong {
  color: #dfe6d6;
  font-weight: 600;
}

.activity-main span,
.activity-main small {
  color: #929d89;
  overflow-wrap: anywhere;
}

.activity-main small {
  font-size: 0.78rem;
}

.event-type,
.completion-mark,
.muted-mark {
  flex-shrink: 0;
  font-size: 0.78rem;
  font-weight: 650;
}

.event-type.join,
.completion-mark {
  color: #c5ed85;
}

.event-type.leave,
.muted-mark {
  color: #9ba397;
}

.empty-note {
  padding: 12px 0 2px;
  color: #929d89;
  font-size: 0.9rem;
}

.state-panel {
  max-width: 620px;
  margin: 18vh auto 0;
  padding: 32px;
  border: 1px solid #30372d;
  border-radius: 14px;
  background: #151a14;
}

.state-panel h1 {
  margin: 10px 0;
  color: #f2f4ed;
  font-size: 2rem;
  font-weight: 700;
}

.state-panel p,
.state-hint {
  color: #a3ad9a;
}

.state-hint {
  margin-top: 14px;
  font-size: 0.88rem;
}

.missing-page {
  margin-top: 24px;
}

.recap-footer {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: 46px;
  padding-top: 18px;
  border-top: 1px solid #30372d;
  color: #7e8877;
  font-size: 0.78rem;
}

@media (max-width: 700px) {
  .recap-shell {
    width: min(100% - 28px, 1080px);
    padding-top: 26px;
  }

  .brand-row {
    margin-bottom: 34px;
  }

  .player-heading {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }

  .metric-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .last-activity-card,
  .recap-footer {
    align-items: flex-start;
    flex-direction: column;
  }

  .data-card {
    padding: 16px;
  }
}

@media (max-width: 420px) {
  .metric-grid {
    grid-template-columns: 1fr;
  }

  .metric-card {
    min-height: 94px;
  }
}
</style>
