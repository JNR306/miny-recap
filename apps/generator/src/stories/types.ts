import type { PlayerStorySlide } from '../../../../packages/encoding/src'

import type {
  AdvancementRecord,
  StatisticRecord,
} from '../importer/local-database'

import type { PlayerSessionRecord } from '../importer/session-reconstruction'

export interface StoryPlayerIdentity {
  playerKey: string
  uuid: string
  name: string | null
}

export interface StorySlideContext {
  importId: string
  player: StoryPlayerIdentity
  getStatistics: () => Promise<StatisticRecord[]>
  getAdvancements: () => Promise<AdvancementRecord[]>
  getSessions: () => Promise<PlayerSessionRecord[]>
}

export interface CompleteStorySlide {
  status: 'complete'
  slide: PlayerStorySlide
}

export interface IncompleteStorySlide {
  status: 'incomplete'
  type: PlayerStorySlide['type']
  requiredFields: string[]
  missingFields: string[]
  reason: string
}

export type StorySlideResolution =
  | CompleteStorySlide
  | IncompleteStorySlide

export interface StorySlideDefinition {
  type: PlayerStorySlide['type']
  requiredFields: readonly string[]
  resolve: (context: StorySlideContext) => Promise<StorySlideResolution>
}
