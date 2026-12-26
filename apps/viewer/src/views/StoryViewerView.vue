<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@oreui-web/vue/button'

import {
  decodePlayerStory,
  type DecodedPlayerStoryPayload,
  type DecodedPlayerStorySlide,
  type PlayerStorySlide,
} from '../../../../packages/encoding/src'

import { STORY_RENDERERS } from '../components/stories/story-registry'

const payload = ref<DecodedPlayerStoryPayload | null>(null)
const activeIndex = ref(0)
const slideProgress = ref(0)
const loading = ref(true)
const error = ref('')

const STORY_WIDTH = 540
const STORY_HEIGHT = 960

const viewportSize = ref({
  width: 0,
  height: 0,
})

const playerName = computed(
  () => payload.value?.player.name?.trim() || 'Player',
)

function isRenderableSlide(
  slide: DecodedPlayerStorySlide,
): slide is PlayerStorySlide {
  return Object.prototype.hasOwnProperty.call(
    STORY_RENDERERS,
    slide.type,
  )
}

const displayedSlides = computed(
  () => payload.value?.slides.filter(isRenderableSlide) ?? [],
)

const currentSlide = computed(
  () => displayedSlides.value[activeIndex.value] ?? null,
)

const currentRenderer = computed(() => {
  const slide = currentSlide.value

  if (!slide) return null

  const renderer = STORY_RENDERERS[slide.type]

  return {
    component: renderer.component,
    props: renderer.getProps(slide, playerName.value),
  }
})

const storyScale = computed(() => {
  if (
    viewportSize.value.width === 0 ||
    viewportSize.value.height === 0
  ) {
    return 1
  }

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
  '--story-card-half-width': `${(STORY_WIDTH * storyScale.value) / 2}px`,
}))

const storyFrameStyle = computed(() => ({
  width: `${STORY_WIDTH * storyScale.value}px`,
  height: `${STORY_HEIGHT * storyScale.value}px`,
}))

const storyCardStyle = computed(() => ({
  transform: `scale(${storyScale.value})`,
}))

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

  if (!currentSlide.value) return

  const startedAt = Date.now()

  autoplayInterval = window.setInterval(() => {
    const elapsed = Date.now() - startedAt

    slideProgress.value = Math.min(
      100,
      (elapsed / 15_000) * 100,
    )

    if (elapsed >= 15_000) {
      clearAutoplay()

      if (activeIndex.value < displayedSlides.value.length - 1) {
        activeIndex.value += 1
      }
    }
  }, 100)
}

watch([activeIndex, displayedSlides], startAutoplay)

function getSegmentProgress(index: number): number {
  if (index < activeIndex.value) return 100
  if (index === activeIndex.value) return slideProgress.value

  return 0
}

function goToPrevious() {
  if (activeIndex.value > 0) {
    activeIndex.value -= 1
  }
}

function goToNext() {
  if (activeIndex.value < displayedSlides.value.length - 1) {
    activeIndex.value += 1
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft' && activeIndex.value > 0) {
    event.preventDefault()
    goToPrevious()
  } else if (
    event.key === 'ArrowRight' &&
    activeIndex.value < displayedSlides.value.length - 1
  ) {
    event.preventDefault()
    goToNext()
  }
}

async function loadStory() {
  clearAutoplay()
  loading.value = true
  error.value = ''
  payload.value = null
  activeIndex.value = 0

  try {
    const decoded = await decodePlayerStory(window.location.hash)

    if (!decoded.slides.some(isRenderableSlide)) {
      throw new Error(
        'This story does not contain any slides that this viewer can display.',
      )
    }

    payload.value = decoded
  } catch (loadError) {
    error.value =
      loadError instanceof Error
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

    <div
      v-else
      class="story-layout"
      :style="storyLayoutStyle"
    >
      <div
        v-if="activeIndex > 0"
        class="story-navigation previous-navigation"
      >
        <Button
          type="button"
          color="secondary"
          class="story-arrow"
          aria-label="Previous story page"
          @click="goToPrevious"
        >&lt;</Button>
      </div>

      <div
        class="story-card-frame"
        :style="storyFrameStyle"
      >
        <article
          :class="['story-card', `slide-${activeIndex}`]"
          :style="storyCardStyle"
        >
          <div
            class="story-progress"
            role="group"
            aria-label="Story progress"
            :style="{
              gridTemplateColumns: `repeat(${displayedSlides.length}, minmax(0, 1fr))`,
            }"
          >
            <div
              v-for="(slide, index) in displayedSlides"
              :key="`${slide.type}-${index}`"
              class="story-progress-track"
              role="progressbar"
              :aria-label="`${slide.type} story progress`"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(getSegmentProgress(index))"
            >
              <div
                class="story-progress-fill"
                :style="{
                  width: `${getSegmentProgress(index)}%`,
                }"
              />
            </div>
          </div>

          <component
            v-if="currentRenderer"
            :is="currentRenderer.component"
            v-bind="currentRenderer.props"
          />

          <footer class="story-footer">
            <span>MINY RECAP 2026</span>
            <span>{{ playerName }}</span>
          </footer>
        </article>
      </div>

      <div
        v-if="activeIndex < displayedSlides.length - 1"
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

.story-card :deep(.slide-content) {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 28px;
  padding: 40px 0;
}

.story-card :deep(.story-eyebrow) {
  margin-bottom: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.16em;
}

.story-card :deep(.slide-content h1) {
  font-size: 58px;
  font-weight: 850;
  letter-spacing: -0.065em;
  line-height: 0.98;
  overflow-wrap: anywhere;
}

.story-card :deep(.slide-content h1 span) {
  color: #d7f0a8;
}

.story-card :deep(.story-caption) {
  color: rgba(255, 255, 255, 0.66);
  font-size: 14px;
  font-weight: 550;
}

.story-card :deep(.story-empty) {
  color: rgba(255, 255, 255, 0.8);
  line-height: 1.5;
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
