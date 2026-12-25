
import { describe, expect, it } from 'vitest'

import {
  resolvePlayerPage,
  type PlayerPageContext,
  type PlayerPageDataSource,
} from '../../../../../packages/core/src/page-data'

import type {
  PlayerAdvancementRecord,
  PlayerLogEventRecord,
  PlayerSessionRecord,
  PlayerStatisticRecord,
} from '../../../../../packages/schemas/src/pages'

const context: PlayerPageContext = {
  importId: 'test-import',
  playerUuid: '123e4567-e89b-12d3-a456-426614174000',
  playerName: 'Steve',
}

const statistics: PlayerStatisticRecord[] = [
  {
    id: 'stat-1',
    importId: context.importId,
    uuid: context.playerUuid,
    category: 'minecraft:custom',
    statistic: 'minecraft:play_time',
    value: 1200,
  },
  {
    id: 'stat-2',
    importId: context.importId,
    uuid: context.playerUuid,
    category: 'minecraft:mined',
    statistic: 'minecraft:stone',
    value: 50,
  },
]

const advancements: PlayerAdvancementRecord[] = [
  {
    id: 'adv-1',
    importId: context.importId,
    uuid: context.playerUuid,
    advancement: 'minecraft:story/root',
    kind: 'advancement',
    completed: true,
    criteria: {},
  },
  {
    id: 'adv-2',
    importId: context.importId,
    uuid: context.playerUuid,
    advancement: 'minecraft:story/mine_stone',
    kind: 'advancement',
    completed: false,
    criteria: {},
  },
  {
    id: 'recipe-1',
    importId: context.importId,
    uuid: context.playerUuid,
    advancement: 'minecraft:recipes/building_blocks/stone',
    kind: 'recipe',
    completed: true,
    criteria: {},
  },
]

const sessions: PlayerSessionRecord[] = [
  {
    id: 'session-1',
    importId: context.importId,
    uuid: null,
    playerName: 'Steve',
    playerKey: 'steve',
    joinedAt: 1000,
    leftAt: 61000,
    durationMs: 60000,
    joinEventId: 'join-1',
    leaveEventId: 'leave-1',
    joinedAtEstimated: false,
    leftAtEstimated: false,
    status: 'complete',
  },
  {
    id: 'session-2',
    importId: context.importId,
    uuid: null,
    playerName: 'Steve',
    playerKey: 'steve',
    joinedAt: 62000,
    leftAt: 92000,
    durationMs: 30000,
    joinEventId: 'join-2',
    leaveEventId: 'leave-2',
    joinedAtEstimated: false,
    leftAtEstimated: false,
    status: 'complete',
  },
  {
    id: 'session-3',
    importId: context.importId,
    uuid: null,
    playerName: 'Steve',
    playerKey: 'steve',
    joinedAt: 100000,
    leftAt: null,
    durationMs: null,
    joinEventId: 'join-3',
    leaveEventId: null,
    joinedAtEstimated: false,
    leftAtEstimated: null,
    status: 'open',
  },
]

const events: PlayerLogEventRecord[] = [
  {
    id: 'join-1',
    importId: context.importId,
    sourceFile: 'latest.log',
    lineNumber: 1,
    player: 'Steve',
    playerKey: 'steve',
    eventType: 'join',
    message: 'Steve joined the game',
    date: null,
    time: null,
    timestamp: 1000,
    timestampEstimated: false,
    level: 'INFO',
  },
  {
    id: 'leave-1',
    importId: context.importId,
    sourceFile: 'latest.log',
    lineNumber: 2,
    player: 'Steve',
    playerKey: 'steve',
    eventType: 'leave',
    message: 'Steve left the game',
    date: null,
    time: null,
    timestamp: 61000,
    timestampEstimated: false,
    level: 'INFO',
  },
  {
    id: 'join-3',
    importId: context.importId,
    sourceFile: 'latest.log',
    lineNumber: 3,
    player: 'Steve',
    playerKey: 'steve',
    eventType: 'join',
    message: 'Steve joined the game',
    date: null,
    time: null,
    timestamp: 100000,
    timestampEstimated: false,
    level: 'INFO',
  },
]

const source: PlayerPageDataSource = {
  async getPlayerStatistics() {
    return statistics
  },

  async getPlayerAdvancements() {
    return advancements
  },

  async getPlayerSessions() {
    return sessions
  },

  async getPlayerLogEvents() {
    return events
  },
}

describe('player page data definitions', () => {
  it('resolves the player overview using the individual field resolvers', async () => {
    const result = await resolvePlayerPage(
      'player-overview',
      context,
      source,
    )

    expect(result.pageType).toBe('player-overview')
    expect(result.schemaVersion).toBe(1)

    expect(result.data).toMatchObject({
      player: {
        uuid: context.playerUuid,
        name: 'Steve',
      },
      playTimeTicks: 1200,
      completedAdvancementCount: 1,
      unlockedRecipeCount: 1,
      sessionCount: 3,
      totalSessionDurationMs: 90000,
      longestSessionDurationMs: 60000,
      lastActivityAt: 100000,
    })
  })

  it('resolves statistics as a separate page type', async () => {
    const result = await resolvePlayerPage(
      'player-statistics',
      context,
      source,
    )

    expect(result.data.totalStatisticEntries).toBe(2)
    expect(result.data.minedBlocks).toBe(50)
    expect(result.data.categories).toEqual([
      'minecraft:custom',
      'minecraft:mined',
    ])
  })

  it('resolves achievements and recipes independently', async () => {
    const result = await resolvePlayerPage(
      'player-achievements',
      context,
      source,
    )

    expect(result.data.completedAdvancementCount).toBe(1)
    expect(result.data.totalAdvancementCount).toBe(2)
    expect(result.data.unlockedRecipeCount).toBe(1)
    expect(result.data.incompleteAdvancements).toHaveLength(1)
  })
})
