<script setup lang="ts">
import type { WelcomeStorySlide } from './story-types'

defineProps<{
  slide: WelcomeStorySlide
  playerName: string
}>()
</script>

<template>
  <section class="slide-content welcome-content">
    <p class="story-eyebrow">YOUR ADVENTURE, RECAP'D</p>
    <h1>Hey,<br /><span>{{ playerName }}.</span></h1>
    <p class="welcome-quote">{{ slide.quote }}</p>

    <div class="welcome-decoration" aria-hidden="true">
      <span class="pixel pixel-one" />
      <span class="pixel pixel-two" />
      <span class="pixel pixel-three" />
      <span class="pixel pixel-four" />
      <span class="pixel pixel-five" />
    </div>
  </section>
</template>

<style scoped>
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
</style>
