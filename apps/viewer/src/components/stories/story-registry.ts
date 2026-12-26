import type { Component } from 'vue'

import type { PlayerStorySlide } from './story-types'

import WelcomeStory from './WelcomeStory.vue'
import TopBlocksStory from './TopBlocksStory.vue'
import LongestSessionStory from './LongestSessionStory.vue'
import AchievementsStory from './AchievementsStory.vue'

import type {
  AchievementsStorySlide,
  LongestSessionStorySlide,
  TopBlocksStorySlide,
  WelcomeStorySlide,
} from './story-types'

interface StoryRenderer {
  component: Component
  getProps: (
    slide: PlayerStorySlide,
    playerName: string,
  ) => Record<string, unknown>
}

function createRenderer<TSlide extends PlayerStorySlide>(
  component: Component,
  getProps: (
    slide: TSlide,
    playerName: string,
  ) => Record<string, unknown>,
): StoryRenderer {
  return {
    component,

    getProps(slide, playerName) {
      return getProps(slide as TSlide, playerName)
    },
  }
}

export const STORY_RENDERERS = {
  welcome: createRenderer<WelcomeStorySlide>(
    WelcomeStory,
    (slide, playerName) => ({
      slide,
      playerName,
    }),
  ),

  'top-5-blocks': createRenderer<TopBlocksStorySlide>(
    TopBlocksStory,
    (slide) => ({
      slide,
    }),
  ),

  'longest-session': createRenderer<LongestSessionStorySlide>(
    LongestSessionStory,
    (slide) => ({
      slide,
    }),
  ),

  advancements: createRenderer<AchievementsStorySlide>(
    AchievementsStory,
    (slide) => ({
      slide,
    }),
  ),
} satisfies Record<PlayerStorySlide['type'], StoryRenderer>
