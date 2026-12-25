<script setup lang="ts">
import '@oreui-web/vue/styles.css'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@oreui-web/vue/button'

import {
  decodePlayerStory,
  type PlayerStoryPayload,
} from '../../../../packages/encoding/src'

const payload = ref<PlayerStoryPayload | null>(null)
const activeIndex = ref(0)
const slideProgress = ref(0)
const loading = ref(true)
const error = ref('')

const currentSlide = computed(() => payload.value?.slides[activeIndex.value] ?? null)
const playerName = computed(() => payload.value?.player.name?.trim() || 'Player')

const STORY_WIDTH = 540
const STORY_HEIGHT = 960
const viewportSize = ref({ width: 0, height: 0 })
const storyScale = computed(() => {
  if (viewportSize.value.width === 0 || viewportSize.value.height === 0) return 1

  return Math.max(
    0.1,
    Math.min(
      1,
      (viewportSize.value.width - 24) / STORY_WIDTH,
      (viewportSize.value.height - 24) / STORY_HEIGHT,
    ),
  )
})
const storyLayoutStyle = computed(() => ({
  '--story-card-width': `${STORY_WIDTH * storyScale.value}px`,
  '--story-card-half-width': `${(STORY_WIDTH * storyScale.value) / 2}px`,
}))
const storyFrameStyle = computed(() => ({
  width: `${STORY_WIDTH * storyScale.value}px`,
  height: `${STORY_HEIGHT * storyScale.value}px`,
}))
const storyCardStyle = computed(() => ({
  transform: `scale(${storyScale.value})`,
}))

const topBlockMaximum = computed(() => {
  if (!currentSlide.value || currentSlide.value.type !== 'top-5-blocks') return 0
  return Math.max(1, ...currentSlide.value.blocks.map((block) => block.count))
})

let autoplayInterval: number | null = null

function clearAutoplay() {
  if (autoplayInterval !== null) {
    window.clearInterval(autoplayInterval)
    autoplayInterval = null
  }
}

function startAutoplay() {
  clearAutoplay()
  slideProgress.value = 0

  if (!payload.value) return

  const startedAt = Date.now()
  autoplayInterval = window.setInterval(() => {
    const elapsed = Date.now() - startedAt
    slideProgress.value = Math.min(100, (elapsed / 15_000) * 100)

    if (elapsed >= 15_000) {
      clearAutoplay()

      if (activeIndex.value < payload.value!.slides.length - 1) {
        activeIndex.value += 1
      }
    }
  }, 100)
}

watch([activeIndex, payload], startAutoplay)

function getSegmentProgress(index: number): number {
  if (index < activeIndex.value) return 100
  if (index === activeIndex.value) return slideProgress.value
  return 0
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value)
}

function formatBlockName(identifier: string): string {
  const name = identifier.includes(':')
    ? identifier.slice(identifier.indexOf(':') + 1)
    : identifier

  return name
    .replace(/[_.-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function formatDuration(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds)) return 'No session data'

  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60

  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m`

  const seconds = Math.floor(Math.max(0, milliseconds) / 1000)
  return `${seconds}s`
}

function formatDay(timestamp: number | null): string {
  if (timestamp === null || !Number.isFinite(timestamp)) return 'Date unavailable'

  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'

  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function goToPrevious() {
  if (activeIndex.value > 0) activeIndex.value -= 1
}

function goToNext() {
  const lastIndex = (payload.value?.slides.length ?? 1) - 1
  if (activeIndex.value < lastIndex) activeIndex.value += 1
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft' && activeIndex.value > 0) {
    event.preventDefault()
    goToPrevious()
  } else if (event.key === 'ArrowRight' && activeIndex.value < (payload.value?.slides.length ?? 1) - 1) {
    event.preventDefault()
    goToNext()
  }
}

async function loadStory() {
  clearAutoplay()
  loading.value = true
  error.value = ''

  try {
    payload.value = await decodePlayerStory(window.location.hash)
    activeIndex.value = 0
  } catch (loadError) {
    payload.value = null
    error.value = loadError instanceof Error
      ? loadError.message
      : 'The player story could not be opened.'
  } finally {
    loading.value = false
  }
}

function handleHashChange() {
  void loadStory()
}

function updateViewportSize() {
  viewportSize.value = {
    width: window.innerWidth,
    height: window.innerHeight,
  }
}

onMounted(() => {
  updateViewportSize()
  void loadStory()
  window.addEventListener('resize', updateViewportSize)
  window.addEventListener('hashchange', handleHashChange)
  window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  clearAutoplay()
  window.removeEventListener('resize', updateViewportSize)
  window.removeEventListener('hashchange', handleHashChange)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <main class="story-viewer">
    <div v-if="loading" class="story-state">
      <h1>Preparing your story...</h1>
    </div>

    <div v-else-if="!payload || !currentSlide" class="story-state">
      <h1>Story unavailable</h1>
      <p>{{ error }}</p>
    </div>

    <div v-else class="story-layout" :style="storyLayoutStyle">
      <div v-if="activeIndex > 0" class="story-navigation previous-navigation">
        <Button
          type="button"
          color="secondary"
          class="story-arrow"
          aria-label="Previous story page"
          @click="goToPrevious"
        >&lt;</Button>
      </div>

      <div class="story-card-frame" :style="storyFrameStyle">
        <article
          :class="['story-card', `slide-${activeIndex}`]"
          :style="storyCardStyle"
        >
          <div class="story-progress" role="group" aria-label="Story progress">
            <div
              v-for="(slide, index) in payload.slides"
              :key="slide.type"
              class="story-progress-track"
              role="progressbar"
              :aria-label="`${slide.type} story progress`"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(getSegmentProgress(index))"
            >
              <div
                class="story-progress-fill"
                :style="{ width: `${getSegmentProgress(index)}%` }"
              />
            </div>
          </div>

          <section v-if="currentSlide.type === 'welcome'" class="slide-content welcome-content">
            <p class="story-eyebrow">YOUR ADVENTURE, RECAP'D</p>
            <h1>Hey,<br /><span>{{ playerName }}.</span></h1>
            <p class="welcome-quote">{{ currentSlide.quote }}</p>
            <div class="welcome-decoration" aria-hidden="true">
              <span class="pixel pixel-one" />
              <span class="pixel pixel-two" />
              <span class="pixel pixel-three" />
              <span class="pixel pixel-four" />
              <span class="pixel pixel-five" />
            </div>
          </section>

          <section v-else-if="currentSlide.type === 'top-5-blocks'" class="slide-content blocks-content">
            <div>
              <p class="story-eyebrow">YOU REALLY DUG DEEP</p>
              <h1>Your top<br /><span>5 blocks.</span></h1>
            </div>

            <div v-if="currentSlide.blocks.length > 0" class="block-ranking">
              <div
                v-for="(block, index) in currentSlide.blocks"
                :key="block.name"
                class="block-ranking-item"
              >
                <div class="block-ranking-heading">
                  <span class="block-rank">0{{ index + 1 }}</span>
                  <span class="block-name">{{ formatBlockName(block.name) }}</span>
                  <strong>{{ formatNumber(block.count) }}</strong>
                </div>
                <div class="block-bar-track">
                  <span :style="{ width: `${(block.count / topBlockMaximum) * 100}%` }" />
                </div>
              </div>
            </div>
            <p v-else class="story-empty">No mined block statistics were found this time.</p>

            <p class="story-caption">The world didn't dig itself.</p>
          </section>

          <section v-else-if="currentSlide.type === 'longest-session'" class="slide-content session-content">
            <div>
              <p class="story-eyebrow">JUST ONE MORE MINUTE?</p>
              <h1>Your longest<br /><span>session.</span></h1>
            </div>

            <div class="session-highlight">
              <strong>{{ formatDuration(currentSlide.durationMs) }}</strong>
              <span>{{ formatDay(currentSlide.joinedAt) }}</span>
            </div>

            <p class="story-caption">You were really in the zone.</p>
          </section>

          <section v-else class="slide-content achievements-content">
            <div>
              <p class="story-eyebrow">LOOK AT YOU GO</p>
              <h1>Achievements<br /><span>unlocked.</span></h1>
            </div>

            <div class="achievement-highlight">
              <strong>{{ formatNumber(currentSlide.completed) }}</strong>
              <span>advancements completed</span>
            </div>

            <p class="story-caption">Not bad, adventurer.</p>
          </section>

          <footer class="story-footer">
            <span>MINY RECAP 2026</span>
            <span>{{ playerName }}</span>
          </footer>
        </article>
      </div>

      <div
        v-if="activeIndex < payload.slides.length - 1"
        class="story-navigation next-navigation"
      >
        <Button
          type="button"
          color="secondary"
          class="story-arrow"
          aria-label="Next story page"
          @click="goToNext"
        >&gt;</Button>
      </div>
    </div>
  </main>
</template>

<style scoped>
.story-viewer {
  display: grid;
  width: 100%;
  min-height: 100svh;
  place-items: center;
  padding: 0;
  overflow: hidden;
}

.story-layout {
  position: relative;
  display: grid;
  width: 100%;
  min-height: 100svh;
  box-sizing: border-box;
  place-items: center;
  padding: 12px;
  overflow: hidden;
}

.story-card-frame {
  position: relative;
  flex: none;
}

.story-card {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  width: 540px;
  height: 960px;
  box-sizing: border-box;
  flex-direction: column;
  justify-content: flex-start;
  overflow: hidden;
  padding: 38px;
  border: 0;
  border-radius: 0;
  color: #f7f8f2;
  transform-origin: top left;
}

.story-card.slide-0 {
  background: linear-gradient(155deg, #294a36 0%, #17271f 55%, #101812 100%);
}

.story-card.slide-1 {
  background: linear-gradient(155deg, #1d4055 0%, #162a3b 52%, #111923 100%);
}

.story-card.slide-2 {
  background: linear-gradient(155deg, #67452c 0%, #37271f 55%, #1e1715 100%);
}

.story-card.slide-3 {
  background: linear-gradient(155deg, #513365 0%, #30233e 55%, #191522 100%);
}

.story-progress {
  display: grid;
  width: 100%;
  flex: 0 0 auto;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
  margin-bottom: 34px;
}

.story-progress-track {
  display: block;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  height: 4px;
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.32);
}

.story-progress-fill {
  display: block;
  width: 0;
  height: 100%;
  border-radius: 0;
  background: #fff;
  transition: width 100ms linear;
}

.slide-content {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 28px;
  padding: 40px 0;
}

.story-eyebrow {
  margin-bottom: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.16em;
}

.slide-content h1 {
  font-size: 58px;
  font-weight: 850;
  letter-spacing: -0.065em;
  line-height: 0.98;
  overflow-wrap: anywhere;
}

.slide-content h1 span {
  color: #d7f0a8;
}

.welcome-content {
  justify-content: center;
}

.welcome-quote {
  max-width: 340px;
  margin-top: 20px;
  color: rgba(255, 255, 255, 0.86);
  font-size: 23px;
  font-weight: 550;
  line-height: 1.4;
}

.welcome-decoration {
  position: relative;
  width: 100%;
  height: 116px;
  margin-top: 36px;
}

.pixel {
  position: absolute;
  display: block;
  border: 2px solid rgba(222, 245, 188, 0.42);
  background: rgba(195, 234, 151, 0.12);
  transform: rotate(45deg);
}

.pixel-one {
  top: 28px;
  left: 12%;
  width: 34px;
  height: 34px;
}

.pixel-two {
  top: 3px;
  left: 38%;
  width: 54px;
  height: 54px;
}

.pixel-three {
  top: 48px;
  left: 66%;
  width: 27px;
  height: 27px;
}

.pixel-four {
  top: 12px;
  left: 82%;
  width: 18px;
  height: 18px;
}

.pixel-five {
  top: 70px;
  left: 35%;
  width: 13px;
  height: 13px;
}

.blocks-content {
  justify-content: space-between;
  gap: 18px;
}

.block-ranking {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.block-ranking-item {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.block-ranking-heading {
  display: grid;
  grid-template-columns: 25px minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 8px;
}

.block-rank {
  color: rgba(255, 255, 255, 0.5);
  font-size: 12px;
  font-weight: 800;
}

.block-name {
  min-width: 0;
  font-size: 15px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.block-ranking-heading strong {
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

.block-bar-track {
  height: 8px;
  overflow: hidden;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.16);
}

.block-bar-track span {
  display: block;
  height: 100%;
  background: #b7dcf3;
}

.story-caption {
  color: rgba(255, 255, 255, 0.66);
  font-size: 14px;
  font-weight: 550;
}

.story-empty {
  color: rgba(255, 255, 255, 0.8);
  line-height: 1.5;
}

.session-highlight,
.achievement-highlight {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.session-highlight strong,
.achievement-highlight strong {
  color: #ffe0b9;
  font-size: 82px;
  font-weight: 850;
  letter-spacing: -0.075em;
  line-height: 0.95;
  overflow-wrap: anywhere;
}

.session-highlight span,
.achievement-highlight span {
  max-width: 320px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 17px;
  line-height: 1.4;
}

.achievements-content .achievement-highlight strong {
  color: #e5c4ff;
}

.story-footer {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  padding-top: 16px;
  border-top: 2px solid rgba(255, 255, 255, 0.2);
  color: rgba(255, 255, 255, 0.72);
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.story-footer span:last-child {
  max-width: 58%;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.story-navigation {
  position: absolute;
  z-index: 3;
  top: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  transform: translateY(-50%);
}

.story-navigation.previous-navigation {
  left: max(8px, calc(50% - var(--story-card-half-width, 270px) - 64px));
}

.story-navigation.next-navigation {
  right: max(8px, calc(50% - var(--story-card-half-width, 270px) - 64px));
}

.story-arrow {
  box-sizing: border-box;
  width: 48px;
  min-width: 48px;
  max-width: 48px;
  height: 48px;
  min-height: 48px;
  max-height: 48px;
  aspect-ratio: 1 / 1;
}

.story-state {
  width: min(100%, 440px);
  padding: 28px;
  border: 2px solid currentColor;
  border-radius: 0;
}

.story-state h1 {
  font-size: 1.7rem;
}

.story-state p {
  margin-top: 12px;
}

@media (max-width: 620px) {
  .story-navigation.previous-navigation {
    left: 6px;
  }

  .story-navigation.next-navigation {
    right: 6px;
  }

  .story-arrow {
    width: 40px;
    min-width: 40px;
    max-width: 40px;
    height: 40px;
    min-height: 40px;
    max-height: 40px;
    aspect-ratio: 1 / 1;
  }
}
</style>
