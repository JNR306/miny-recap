import type { PageDataSchema } from './page-schema'

export interface PlayerPageIdentity {
  key: string
  uuid: string | null
  name: string | null
}

export interface PlayerStatisticRecord {
  id: string
  importId: string
  uuid: string
  category: string
  statistic: string
  value: number
}

export interface PlayerAdvancementRecord {
  id: string
  importId: string
  uuid: string
  advancement: string
  kind: 'advancement' | 'recipe'
  completed: boolean
  criteria: Record<string, unknown>
}

export interface PlayerSessionRecord {
  id: string
  importId: string
  uuid: string | null
  playerName: string
  playerKey: string
  joinedAt: number | null
  leftAt: number | null
  durationMs: number | null
  joinEventId: string
  leaveEventId: string | null
  joinedAtEstimated: boolean
  leftAtEstimated: boolean | null
  status: 'complete' | 'open'
}

export interface PlayerLogEventRecord {
  id: string
  importId: string
  sourceFile: string
  lineNumber: number
  player: string
  playerKey: string
  eventType: 'join' | 'leave'
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  timestampEstimated: boolean
  level: string | null
}

export interface PlayerOverviewPageData {
  player: PlayerPageIdentity
  playTimeTicks: number | null
  completedAdvancementCount: number
  unlockedRecipeCount: number
  sessionCount: number
  totalSessionDurationMs: number
  longestSessionDurationMs: number | null
  lastActivityAt: number | null
}

export interface PlayerStatisticsPageData {
  statistics: PlayerStatisticRecord[]
  categories: string[]
  totalStatisticEntries: number
  minedBlocks: number
  playTimeTicks: number | null
}

export interface PlayerActivityPageData {
  sessions: PlayerSessionRecord[]
  logEvents: PlayerLogEventRecord[]
  sessionCount: number
  completedSessionCount: number
  totalSessionDurationMs: number
  averageSessionDurationMs: number | null
  longestSessionDurationMs: number | null
  unmatchedLogoutCount: number
}

export interface PlayerAchievementsPageData {
  completedAdvancements: PlayerAdvancementRecord[]
  incompleteAdvancements: PlayerAdvancementRecord[]
  unlockedRecipes: PlayerAdvancementRecord[]
  completedAdvancementCount: number
  totalAdvancementCount: number
  unlockedRecipeCount: number
}

export interface PlayerPageDataByType {
  'player-overview': PlayerOverviewPageData
  'player-statistics': PlayerStatisticsPageData
  'player-activity': PlayerActivityPageData
  'player-achievements': PlayerAchievementsPageData
}

export type PlayerPageType = keyof PlayerPageDataByType

export type StoredPlayerPageData = {
  [K in PlayerPageType]: {
    id: string
    importId: string
    playerKey: string
    playerUuid: string | null
    playerName: string | null
    pageType: K
    schemaVersion: number
    generatedAt: number
    data: PlayerPageDataByType[K]
  }
}[PlayerPageType]

export const PLAYER_OVERVIEW_PAGE_SCHEMA = {
  type: 'player-overview',
  version: 1,
  title: 'Player Overview',
  description: 'A summary of an individual player.',
  fields: {
    player: {
      label: 'Player',
      type: 'object',
    },
    playTimeTicks: {
      label: 'Playtime',
      type: 'number',
      nullable: true,
    },
    completedAdvancementCount: {
      label: 'Completed advancements',
      type: 'number',
    },
    unlockedRecipeCount: {
      label: 'Unlocked recipes',
      type: 'number',
    },
    sessionCount: {
      label: 'Sessions',
      type: 'number',
    },
    totalSessionDurationMs: {
      label: 'Total session duration',
      type: 'duration',
    },
    longestSessionDurationMs: {
      label: 'Longest session',
      type: 'duration',
      nullable: true,
    },
    lastActivityAt: {
      label: 'Last activity',
      type: 'timestamp',
      nullable: true,
    },
  },
} satisfies PageDataSchema<PlayerOverviewPageData>

export const PLAYER_STATISTICS_PAGE_SCHEMA = {
  type: 'player-statistics',
  version: 1,
  title: 'Player Statistics',
  description: 'Detailed Minecraft statistics for a player.',
  fields: {
    statistics: {
      label: 'Statistics',
      type: 'statistic-list',
    },
    categories: {
      label: 'Categories',
      type: 'text-list',
    },
    totalStatisticEntries: {
      label: 'Statistic entries',
      type: 'number',
    },
    minedBlocks: {
      label: 'Mined blocks',
      type: 'number',
    },
    playTimeTicks: {
      label: 'Playtime',
      type: 'number',
      nullable: true,
    },
  },
} satisfies PageDataSchema<PlayerStatisticsPageData>

export const PLAYER_ACTIVITY_PAGE_SCHEMA = {
  type: 'player-activity',
  version: 1,
  title: 'Player Activity',
  description: 'Login sessions and activity history.',
  fields: {
    sessions: {
      label: 'Sessions',
      type: 'session-list',
    },
    logEvents: {
      label: 'Login and logout events',
      type: 'event-list',
    },
    sessionCount: {
      label: 'Total sessions',
      type: 'number',
    },
    completedSessionCount: {
      label: 'Completed sessions',
      type: 'number',
    },
    totalSessionDurationMs: {
      label: 'Total session duration',
      type: 'duration',
    },
    averageSessionDurationMs: {
      label: 'Average session duration',
      type: 'duration',
      nullable: true,
    },
    longestSessionDurationMs: {
      label: 'Longest session',
      type: 'duration',
      nullable: true,
    },
    unmatchedLogoutCount: {
      label: 'Unmatched logout events',
      type: 'number',
    },
  },
} satisfies PageDataSchema<PlayerActivityPageData>

export const PLAYER_ACHIEVEMENTS_PAGE_SCHEMA = {
  type: 'player-achievements',
  version: 1,
  title: 'Player Achievements',
  description: 'Advancement progress and unlocked recipes.',
  fields: {
    completedAdvancements: {
      label: 'Completed advancements',
      type: 'advancement-list',
    },
    incompleteAdvancements: {
      label: 'Incomplete advancements',
      type: 'advancement-list',
    },
    unlockedRecipes: {
      label: 'Unlocked recipes',
      type: 'advancement-list',
    },
    completedAdvancementCount: {
      label: 'Completed advancements',
      type: 'number',
    },
    totalAdvancementCount: {
      label: 'Total advancements',
      type: 'number',
    },
    unlockedRecipeCount: {
      label: 'Unlocked recipes',
      type: 'number',
    },
  },
} satisfies PageDataSchema<PlayerAchievementsPageData>
