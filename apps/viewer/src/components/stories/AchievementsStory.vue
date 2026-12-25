<script setup lang="ts">
import type { AchievementsStorySlide } from './story-types'

defineProps<{
  slide: AchievementsStorySlide
}>()

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value)
}
</script>

<template>
  <section class="slide-content achievements-content">
    <div>
      <p class="story-eyebrow">LOOK AT YOU GO</p>
      <h1>Achievements<br /><span>unlocked.</span></h1>
    </div>

    <div class="achievement-highlight">
      <strong>{{ formatNumber(slide.completed) }}</strong>
      <span>advancements completed</span>
    </div>

    <p class="story-caption">Not bad, adventurer.</p>
  </section>
</template>

<style scoped>
.achievement-highlight {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.achievement-highlight strong {
  color: #e5c4ff;
  font-size: 82px;
  font-weight: 850;
  letter-spacing: -0.075em;
  line-height: 0.95;
  overflow-wrap: anywhere;
}

.achievement-highlight span {
  max-width: 320px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 17px;
  line-height: 1.4;
}
</style>
