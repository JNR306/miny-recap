import type {
  PlayerStoryPayload,
  PlayerStorySlide,
} from '../../../../packages/encoding/src'

import { createStorySlideContext } from './context'

import { advancementsStory } from './definitions/advancements'
import { longestSessionStory } from './definitions/longest-session'
import { top5BlocksStory } from './definitions/top-5-blocks'
import { welcomeStory } from './definitions/welcome'

import type {
  IncompleteStorySlide,
  StoryPlayerIdentity,
  StorySlideDefinition,
} from './types'

export type {
  IncompleteStorySlide,
  StoryPlayerIdentity,
} from './types'

const STORY_SLIDE_DEFINITIONS = [
  welcomeStory,
  top5BlocksStory,
  longestSessionStory,
  advancementsStory,
] satisfies StorySlideDefinition[]

export interface StoryGenerationResult {
  payload: PlayerStoryPayload
  incompleteSlides: IncompleteStorySlide[]
}

export async function generatePlayerStory(
  importId: string,
  player: StoryPlayerIdentity,
): Promise<StoryGenerationResult> {
  const context = createStorySlideContext(importId, player)

  const results = await Promise.all(
    STORY_SLIDE_DEFINITIONS.map((definition) =>
      definition.resolve(context),
    ),
  )

  const slides: PlayerStorySlide[] = []
  const incompleteSlides: IncompleteStorySlide[] = []

  for (const result of results) {
    if (result.status === 'complete') {
      slides.push(result.slide)
    } else {
      incompleteSlides.push(result)
    }
  }

  return {
    payload: {
      format: 'miny-recap-story',
      version: 1,
      player: {
        uuid: player.uuid,
        name: player.name,
      },
      slides,
    },
    incompleteSlides,
  }
}
