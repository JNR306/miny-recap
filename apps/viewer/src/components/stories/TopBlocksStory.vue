<script setup lang="ts">
import { computed } from 'vue'

import type { TopBlocksStorySlide } from './story-types'

const props = defineProps<{
  slide: TopBlocksStorySlide
}>()

const topBlockMaximum = computed(() =>
  Math.max(1, ...props.slide.blocks.map((block) => block.count)),
)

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

function getBlockWidth(count: number): string {
  return `${(count / topBlockMaximum.value) * 100}%`
}
</script>

<template>
  <section class="slide-content blocks-content">
    <div>
      <p class="story-eyebrow">YOU REALLY DUG DEEP</p>
      <h1>Your top<br /><span>5 blocks.</span></h1>
    </div>

    <div v-if="slide.blocks.length > 0" class="block-ranking">
      <div
        v-for="(block, index) in slide.blocks"
        :key="block.name"
        class="block-ranking-item"
      >
        <div class="block-ranking-heading">
          <span class="block-rank">0{{ index + 1 }}</span>
          <span class="block-name">{{ formatBlockName(block.name) }}</span>
          <strong>{{ formatNumber(block.count) }}</strong>
        </div>

        <div class="block-bar-track">
          <span :style="{ width: getBlockWidth(block.count) }" />
        </div>
      </div>
    </div>

    <p v-else class="story-empty">No mined block statistics were found this time.</p>

    <p class="story-caption">The world didn't dig itself.</p>
  </section>
</template>

<style scoped>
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
</style>
