
import type {
  PlayerPageDataSource,
} from '../../../../packages/core/src/page-data'

import {
  getPlayerAdvancements,
  getPlayerLogEvents,
  getPlayerSessions,
  getPlayerStatistics,
} from '../importer/local-database'

function createPromiseCache<T>() {
  const entries = new Map<string, Promise<T>>()

  return (key: string, load: () => Promise<T>): Promise<T> => {
    const existing = entries.get(key)
    if (existing) return existing

    const pending = Promise.resolve().then(load)
    entries.set(key, pending)

    void pending.catch(() => {
      if (entries.get(key) === pending) {
        entries.delete(key)
      }
    })

    return pending
  }
}

export function createLocalPageDataSource(): PlayerPageDataSource {
  const statisticsCache = createPromiseCache<
    Awaited<ReturnType<typeof getPlayerStatistics>>[number][]
  >()

  const advancementCache = createPromiseCache<
    Awaited<ReturnType<typeof getPlayerAdvancements>>[number][]
  >()

  const sessionCache = createPromiseCache<
    Awaited<ReturnType<typeof getPlayerSessions>>[number][]
  >()

  const eventCache = createPromiseCache<
    Awaited<ReturnType<typeof getPlayerLogEvents>>[number][]
  >()

  return {
    getPlayerStatistics(importId, playerUuid) {
      const key = JSON.stringify([importId, playerUuid.toLowerCase()])

      return statisticsCache(key, () =>
        getPlayerStatistics(importId, playerUuid),
      )
    },

    getPlayerAdvancements(importId, playerUuid) {
      const key = JSON.stringify([importId, playerUuid.toLowerCase()])

      return advancementCache(key, () =>
        getPlayerAdvancements(importId, playerUuid),
      )
    },

    getPlayerSessions(importId, playerName) {
      const key = JSON.stringify([importId, playerName.toLowerCase()])

      return sessionCache(key, () =>
        getPlayerSessions(importId, playerName),
      )
    },

    getPlayerLogEvents(importId, playerName) {
      const key = JSON.stringify([importId, playerName.toLowerCase()])

      return eventCache(key, () =>
        getPlayerLogEvents(importId, playerName),
      )
    },
  }
}
