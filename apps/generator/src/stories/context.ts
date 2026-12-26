import {
  getPlayerAdvancements,
  getPlayerSessions,
  getPlayerStatistics,
} from '../importer/local-database'

import type { StoryPlayerIdentity, StorySlideContext } from './types'

function createCachedLoader<T>(
  load: () => Promise<T>,
): () => Promise<T> {
  let pending: Promise<T> | null = null

  return () => {
    if (!pending) {
      pending = load()
    }

    return pending
  }
}

export function createStorySlideContext(
  importId: string,
  player: StoryPlayerIdentity,
): StorySlideContext {
  return {
    importId,
    player,

    getStatistics: createCachedLoader(() =>
      getPlayerStatistics(importId, player.uuid),
    ),

    getAdvancements: createCachedLoader(() =>
      getPlayerAdvancements(importId, player.uuid),
    ),

    getSessions: createCachedLoader(() => {
      if (!player.name?.trim()) {
        return Promise.resolve([])
      }

      return getPlayerSessions(importId, player.name)
    }),
  }
}
