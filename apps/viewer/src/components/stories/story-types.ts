import type { PlayerStoryPayload } from '../../../../../packages/encoding/src'

export type PlayerStorySlide = PlayerStoryPayload['slides'][number]

export type WelcomeStorySlide = Extract<PlayerStorySlide, { type: 'welcome' }>

export type TopBlocksStorySlide = Extract<PlayerStorySlide, { type: 'top-5-blocks' }>

export type LongestSessionStorySlide = Extract<PlayerStorySlide, { type: 'longest-session' }>

export type AchievementsStorySlide = Extract<PlayerStorySlide, { completed: number }>
