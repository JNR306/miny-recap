<script setup lang="ts">
import type { LongestSessionStorySlide } from './story-types'

defineProps<{
  slide: LongestSessionStorySlide
}>()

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
</script>

<template>
  <section class="slide-content session-content">
    <div>
      <p class="story-eyebrow">JUST ONE MORE MINUTE?</p>
      <h1>Your longest<br /><span>session.</span></h1>
    </div>

    <div class="session-highlight">
      <strong>{{ formatDuration(slide.durationMs) }}</strong>
      <span>{{ formatDay(slide.joinedAt) }}</span>
    </div>

    <p class="story-caption">You were really in the zone.</p>
  </section>
</template>

<style scoped>
.session-highlight {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.session-highlight strong {
  color: #ffe0b9;
  font-size: 82px;
  font-weight: 850;
  letter-spacing: -0.075em;
  line-height: 0.95;
  overflow-wrap: anywhere;
}

.session-highlight span {
  max-width: 320px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 17px;
  line-height: 1.4;
}
</style>
