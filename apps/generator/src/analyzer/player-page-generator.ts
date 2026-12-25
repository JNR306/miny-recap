import {
  resolvePlayerPage,
  type PlayerPageContext,
  type PlayerPageDataSource,
  type PlayerPageType,
} from '../../../../packages/core/src/page-data'

import type {
  PlayerPageIdentity,
  PlayerStatisticRecord,
  PlayerAdvancementRecord,
  PlayerSessionRecord,
  PlayerLogEventRecord,
  StoredPlayerPageData,
} from '../../../../packages/schemas/src/pages'

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(
      request.error ?? new Error('IndexedDB request failed.'),
    )
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(
      transaction.error ?? new Error('IndexedDB transaction was aborted.'),
    )
    transaction.onerror = () => reject(
      transaction.error ?? new Error('IndexedDB transaction failed.'),
    )
  })
}

async function getIndexedRecords<T>(
  database: IDBDatabase,
  storeName: string,
  indexName: string,
  key: IDBValidKey,
): Promise<T[]> {
  const transaction = database.transaction(storeName, 'readonly')
  const completed = transactionDone(transaction)

  const request = transaction
    .objectStore(storeName)
    .index(indexName)
    .getAll(IDBKeyRange.only(key))

  const records = await requestResult<T[]>(request)
  await completed

  return records
}

function createCachedLoader<T>(
  load: (key: string) => Promise<T>,
): (key: string) => Promise<T> {
  const cache = new Map<string, Promise<T>>()

  return (key) => {
    const existing = cache.get(key)
    if (existing) return existing

    const pending = load(key)
    cache.set(key, pending)

    void pending.catch(() => {
      if (cache.get(key) === pending) {
        cache.delete(key)
      }
    })

    return pending
  }
}

function createPageDataSource(database: IDBDatabase): PlayerPageDataSource {
  const loadStatistics = createCachedLoader(
    async (key): Promise<PlayerStatisticRecord[]> => {
      const [importId, playerUuid] = JSON.parse(key) as [string, string]

      return getIndexedRecords<PlayerStatisticRecord>(
        database,
        'statistics',
        'byImportUuid',
        [importId, playerUuid],
      )
    },
  )

  const loadAdvancements = createCachedLoader(
    async (key): Promise<PlayerAdvancementRecord[]> => {
      const [importId, playerUuid] = JSON.parse(key) as [string, string]

      return getIndexedRecords<PlayerAdvancementRecord>(
        database,
        'advancements',
        'byImportUuid',
        [importId, playerUuid],
      )
    },
  )

  const loadSessions = createCachedLoader(
    async (key): Promise<PlayerSessionRecord[]> => {
      const [importId, playerName] = JSON.parse(key) as [string, string]

      return getIndexedRecords<PlayerSessionRecord>(
        database,
        'sessions',
        'byImportPlayer',
        [importId, playerName],
      )
    },
  )

  const loadLogEvents = createCachedLoader(
    async (key): Promise<PlayerLogEventRecord[]> => {
      const [importId, playerName] = JSON.parse(key) as [string, string]

      return getIndexedRecords<PlayerLogEventRecord>(
        database,
        'logEvents',
        'byImportPlayer',
        [importId, playerName],
      )
    },
  )

  return {
    getPlayerStatistics(importId, playerUuid) {
      return loadStatistics(JSON.stringify([
        importId,
        playerUuid.toLowerCase(),
      ]))
    },

    getPlayerAdvancements(importId, playerUuid) {
      return loadAdvancements(JSON.stringify([
        importId,
        playerUuid.toLowerCase(),
      ]))
    },

    getPlayerSessions(importId, playerName) {
      return loadSessions(JSON.stringify([
        importId,
        playerName.toLowerCase(),
      ]))
    },

    getPlayerLogEvents(importId, playerName) {
      return loadLogEvents(JSON.stringify([
        importId,
        playerName.toLowerCase(),
      ]))
    },
  }
}

const PAGE_TYPES: PlayerPageType[] = [
  'player-overview',
  'player-statistics',
  'player-activity',
  'player-achievements',
]

export async function generatePlayerPageData(
  database: IDBDatabase,
  importId: string,
  identities: PlayerPageIdentity[],
  onProgress?: (completed: number, total: number, identity: PlayerPageIdentity) => void,
): Promise<StoredPlayerPageData[]> {
  const source = createPageDataSource(database)
  const generatedPages: StoredPlayerPageData[] = []
  const total = identities.length

  for (let index = 0; index < identities.length; index += 1) {
    const identity = identities[index]!

    const context: PlayerPageContext = {
      importId,
      key: identity.key,
      uuid: identity.uuid,
      name: identity.name,
    }

    const resolvedPages = await Promise.all(
      PAGE_TYPES.map((pageType) =>
        resolvePlayerPage(pageType, context, source),
      ),
    )

    for (const page of resolvedPages) {
      generatedPages.push({
        id: JSON.stringify([importId, identity.key, page.pageType]),
        importId,
        playerKey: identity.key,
        playerUuid: identity.uuid,
        playerName: identity.name,
        pageType: page.pageType as PlayerPageType,
        schemaVersion: page.schemaVersion,
        generatedAt: Date.now(),
        data: page.data,
      } as StoredPlayerPageData)
    }

    onProgress?.(index + 1, total, identity)
  }

  return generatedPages
}
