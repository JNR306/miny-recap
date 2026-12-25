import type {
  PlayerActivityPageData,
  PlayerAchievementsPageData,
  PlayerOverviewPageData,
  PlayerPageDataByType,
  PlayerPageType,
  PlayerSessionRecord,
  PlayerStatisticRecord,
  PageDataSchema,
  PlayerAdvancementRecord,
} from '../../../schemas/src/pages'

import {
  PLAYER_ACTIVITY_PAGE_SCHEMA,
  PLAYER_ACHIEVEMENTS_PAGE_SCHEMA,
  PLAYER_OVERVIEW_PAGE_SCHEMA,
  PLAYER_STATISTICS_PAGE_SCHEMA,
} from '../../../schemas/src/pages'

import type {
  PlayerPageContext,
  PlayerPageDataSource,
} from './data-source'

import {
  definePage,
  resolvePageData,
  type PageDefinition,
  type ResolvedPageData,
} from './page-definition'

function getPlayTimeTicks(statistics: PlayerStatisticRecord[]): number | null {
  const playTime = statistics.find(
    (record) =>
      record.category === 'minecraft:custom' &&
      record.statistic === 'minecraft:play_time',
  )

  if (playTime) return playTime.value

  const legacyPlayTime = statistics.find(
    (record) =>
      record.category === 'minecraft:custom' &&
      record.statistic === 'minecraft:play_one_minute',
  )

  return legacyPlayTime?.value ?? null
}

function getTotalSessionDuration(sessions: PlayerSessionRecord[]): number {
  return sessions.reduce(
    (total, session) => total + (session.durationMs ?? 0),
    0,
  )
}

function getLongestSessionDuration(
  sessions: PlayerSessionRecord[],
): number | null {
  return sessions.reduce<number | null>((longest, session) => {
    if (session.durationMs === null) return longest

    return longest === null
      ? session.durationMs
      : Math.max(longest, session.durationMs)
  }, null)
}

function getLastActivityAt(
  sessions: PlayerSessionRecord[],
  events: { timestamp: number | null }[],
): number | null {
  let latest: number | null = null

  const consider = (timestamp: number | null) => {
    if (timestamp === null) return
    if (latest === null || timestamp > latest) latest = timestamp
  }

  for (const session of sessions) {
    consider(session.joinedAt)
    consider(session.leftAt)
  }

  for (const event of events) {
    consider(event.timestamp)
  }

  return latest
}

function loadStatistics(
  context: PlayerPageContext,
  source: PlayerPageDataSource,
) {
  if (!context.uuid) return Promise.resolve([] as PlayerStatisticRecord[])

  return source.getPlayerStatistics(context.importId, context.uuid)
}

function loadAdvancements(
  context: PlayerPageContext,
  source: PlayerPageDataSource,
) {
  if (!context.uuid) return Promise.resolve([] as PlayerAdvancementRecord[])

  return source.getPlayerAdvancements(context.importId, context.uuid)
}

function loadSessions(
  context: PlayerPageContext,
  source: PlayerPageDataSource,
) {
  if (!context.name) return Promise.resolve([] as PlayerSessionRecord[])

  return source.getPlayerSessions(context.importId, context.name)
}

function loadLogEvents(
  context: PlayerPageContext,
  source: PlayerPageDataSource,
) {
  if (!context.name) return Promise.resolve([] as import('../../../schemas/src/pages').PlayerLogEventRecord[])

  return source.getPlayerLogEvents(context.importId, context.name)
}

export const PLAYER_PAGE_DEFINITIONS = {
  'player-overview': definePage<PlayerOverviewPageData>({
    schema: PLAYER_OVERVIEW_PAGE_SCHEMA,

    resolvers: {
      player: async (context) => ({
        key: context.key,
        uuid: context.uuid,
        name: context.name,
      }),

      playTimeTicks: async (context, source) => {
        return getPlayTimeTicks(await loadStatistics(context, source))
      },

      completedAdvancementCount: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'advancement' && record.completed,
        ).length
      },

      unlockedRecipeCount: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'recipe' && record.completed,
        ).length
      },

      sessionCount: async (context, source) => {
        return (await loadSessions(context, source)).length
      },

      totalSessionDurationMs: async (context, source) => {
        return getTotalSessionDuration(await loadSessions(context, source))
      },

      longestSessionDurationMs: async (context, source) => {
        return getLongestSessionDuration(await loadSessions(context, source))
      },

      lastActivityAt: async (context, source) => {
        const [sessions, events] = await Promise.all([
          loadSessions(context, source),
          loadLogEvents(context, source),
        ])

        return getLastActivityAt(sessions, events)
      },
    },
  }),

  'player-statistics': definePage<PlayerPageDataByType['player-statistics']>({
    schema: PLAYER_STATISTICS_PAGE_SCHEMA,

    resolvers: {
      statistics: loadStatistics,

      categories: async (context, source) => {
        const statistics = await loadStatistics(context, source)

        return [...new Set(statistics.map((record) => record.category))]
          .sort((a, b) => a.localeCompare(b))
      },

      totalStatisticEntries: async (context, source) => {
        return (await loadStatistics(context, source)).length
      },

      minedBlocks: async (context, source) => {
        const statistics = await loadStatistics(context, source)

        return statistics
          .filter((record) => record.category === 'minecraft:mined')
          .reduce((total, record) => total + record.value, 0)
      },

      playTimeTicks: async (context, source) => {
        return getPlayTimeTicks(await loadStatistics(context, source))
      },
    },
  }),

  'player-activity': definePage<PlayerActivityPageData>({
    schema: PLAYER_ACTIVITY_PAGE_SCHEMA,

    resolvers: {
      sessions: loadSessions,
      logEvents: loadLogEvents,

      sessionCount: async (context, source) => {
        return (await loadSessions(context, source)).length
      },

      completedSessionCount: async (context, source) => {
        const sessions = await loadSessions(context, source)

        return sessions.filter((session) => session.status === 'complete').length
      },

      totalSessionDurationMs: async (context, source) => {
        return getTotalSessionDuration(await loadSessions(context, source))
      },

      averageSessionDurationMs: async (context, source) => {
        const sessions = await loadSessions(context, source)
        const durations = sessions
          .map((session) => session.durationMs)
          .filter((duration): duration is number => duration !== null)

        if (durations.length === 0) return null

        return durations.reduce((total, duration) => total + duration, 0) /
          durations.length
      },

      longestSessionDurationMs: async (context, source) => {
        return getLongestSessionDuration(await loadSessions(context, source))
      },

      unmatchedLogoutCount: async (context, source) => {
        const [sessions, events] = await Promise.all([
          loadSessions(context, source),
          loadLogEvents(context, source),
        ])

        const matchedLeaveIds = new Set(
          sessions
            .map((session) => session.leaveEventId)
            .filter((id): id is string => id !== null),
        )

        return events.filter(
          (event) =>
            event.eventType === 'leave' && !matchedLeaveIds.has(event.id),
        ).length
      },
    },
  }),

  'player-achievements': definePage<PlayerAchievementsPageData>({
    schema: PLAYER_ACHIEVEMENTS_PAGE_SCHEMA,

    resolvers: {
      completedAdvancements: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'advancement' && record.completed,
        )
      },

      incompleteAdvancements: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'advancement' && !record.completed,
        )
      },

      unlockedRecipes: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'recipe' && record.completed,
        )
      },

      completedAdvancementCount: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'advancement' && record.completed,
        ).length
      },

      totalAdvancementCount: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'advancement',
        ).length
      },

      unlockedRecipeCount: async (context, source) => {
        const advancements = await loadAdvancements(context, source)

        return advancements.filter(
          (record) => record.kind === 'recipe' && record.completed,
        ).length
      },
    },
  }),
} satisfies {
  [K in PlayerPageType]: PageDefinition<PlayerPageDataByType[K]>
}

export type { PlayerPageType }

export async function resolvePlayerPage<K extends PlayerPageType>(
  pageType: K,
  context: PlayerPageContext,
  source: PlayerPageDataSource,
): Promise<ResolvedPageData<PlayerPageDataByType[K]>> {
  const definition = PLAYER_PAGE_DEFINITIONS[pageType] as PageDefinition<
    PlayerPageDataByType[K]
  >

  return resolvePageData(definition, context, source)
}

export function getPlayerPageSchemas(): PageDataSchema[] {
  return Object.values(PLAYER_PAGE_DEFINITIONS).map(
    (definition) => definition.schema,
  )
}
