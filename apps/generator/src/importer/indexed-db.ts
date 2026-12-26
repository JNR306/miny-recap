import type { LogEventRecord } from './database-types'

const DATABASE_NAME = 'miny-recap'
const DATABASE_VERSION = 6

export const BATCH_SIZE = 500

const IMPORT_DATA_STORES = [
  'players',
  'statistics',
  'advancements',
  'advancementCriteria',
  'logEvents',
  'sessions',
  'pageData',
  'sourceFiles',
] as const

export type StoreName =
  | 'imports'
  | (typeof IMPORT_DATA_STORES)[number]

export function createId(...parts: string[]): string {
  return JSON.stringify(parts)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB request failed.'))
    }
  })
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => {
      reject(transaction.error ?? new Error('IndexedDB transaction was aborted.'))
    }
    transaction.onerror = () => {
      reject(transaction.error ?? new Error('IndexedDB transaction failed.'))
    }
  })
}

function ensureIndex(
  store: IDBObjectStore,
  name: string,
  keyPath: string | string[],
  options?: IDBIndexParameters,
): void {
  if (!store.indexNames.contains(name)) {
    store.createIndex(name, keyPath, options)
  }
}

function ensureStore(
  database: IDBDatabase,
  transaction: IDBTransaction,
  name: string,
  keyPath: string,
): IDBObjectStore {
  if (database.objectStoreNames.contains(name)) {
    return transaction.objectStore(name)
  }

  return database.createObjectStore(name, { keyPath })
}

function createSchema(
  database: IDBDatabase,
  transaction: IDBTransaction,
): void {
  let store = ensureStore(database, transaction, 'imports', 'importId')
  ensureIndex(store, 'byCreatedAt', 'createdAt')

  store = ensureStore(database, transaction, 'players', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byUuid', 'uuid')
  ensureIndex(store, 'byImportUuid', ['importId', 'uuid'], { unique: true })

  store = ensureStore(database, transaction, 'statistics', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byUuid', 'uuid')
  ensureIndex(store, 'byCategory', 'category')
  ensureIndex(store, 'byStatistic', 'statistic')
  ensureIndex(store, 'byValue', 'value')
  ensureIndex(store, 'byImportValue', ['importId', 'value'])
  ensureIndex(store, 'byImportUuid', ['importId', 'uuid'])
  ensureIndex(store, 'byImportStatistic', ['importId', 'statistic'])
  ensureIndex(store, 'byImportCategory', ['importId', 'category'])

  store = ensureStore(database, transaction, 'advancements', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byUuid', 'uuid')
  ensureIndex(store, 'byAdvancement', 'advancement')
  ensureIndex(store, 'byKind', 'kind')
  ensureIndex(store, 'byCompleted', 'completed')
  ensureIndex(store, 'byImportCompleted', ['importId', 'completed'])
  ensureIndex(store, 'byImportUuid', ['importId', 'uuid'])
  ensureIndex(store, 'byImportAdvancement', ['importId', 'advancement'])
  ensureIndex(store, 'byImportKind', ['importId', 'kind'])

  store = ensureStore(database, transaction, 'advancementCriteria', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byUuid', 'uuid')
  ensureIndex(store, 'byCriterion', 'criterion')
  ensureIndex(store, 'byImportUuid', ['importId', 'uuid'])
  ensureIndex(store, 'byImportCriterion', ['importId', 'criterion'])

  store = ensureStore(database, transaction, 'logEvents', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byImportPlayer', ['importId', 'playerKey'])
  ensureIndex(store, 'byImportEventType', ['importId', 'eventType'])
  ensureIndex(store, 'byImportTimestamp', ['importId', 'timestamp'])
  ensureIndex(store, 'bySourceFile', 'sourceFile')

  store = ensureStore(database, transaction, 'sessions', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byPlayer', 'playerKey')
  ensureIndex(store, 'byImportPlayer', ['importId', 'playerKey'])
  ensureIndex(store, 'byJoinedAt', 'joinedAt')
  ensureIndex(store, 'byImportJoinedAt', ['importId', 'joinedAt'])
  ensureIndex(store, 'byStatus', 'status')
  ensureIndex(store, 'byImportStatus', ['importId', 'status'])

  store = ensureStore(database, transaction, 'pageData', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byImportPlayer', ['importId', 'playerKey'])
  ensureIndex(store, 'byImportPageType', ['importId', 'pageType'])
  ensureIndex(store, 'byPageType', 'pageType')

  store = ensureStore(database, transaction, 'sourceFiles', 'id')
  ensureIndex(store, 'byImportId', 'importId')
  ensureIndex(store, 'byType', 'type')
  ensureIndex(store, 'byImportType', ['importId', 'type'])
}

function migrateLegacyLogStore(
  database: IDBDatabase,
  transaction: IDBTransaction,
): void {
  if (database.objectStoreNames.contains('logTokens')) {
    database.deleteObjectStore('logTokens')
  }

  if (!database.objectStoreNames.contains('logs')) return

  const oldStore = transaction.objectStore('logs')
  const targetStore = transaction.objectStore('logEvents')
  const request = oldStore.openCursor()

  request.onsuccess = () => {
    const cursor = request.result

    if (!cursor) {
      database.deleteObjectStore('logs')
      return
    }

    const record = cursor.value as Record<string, unknown>
    const player = typeof record.player === 'string' ? record.player : null
    const eventType = record.eventType

    if (
      player &&
      (eventType === 'join' || eventType === 'leave') &&
      typeof record.id === 'string' &&
      typeof record.importId === 'string'
    ) {
      const message =
        typeof record.message === 'string'
          ? record.message
          : typeof record.raw === 'string'
            ? record.raw
            : `${player} ${eventType === 'join' ? 'joined' : 'left'} the game`

      targetStore.put({
        id: record.id,
        importId: record.importId,
        sourceFile:
          typeof record.sourceFile === 'string' ? record.sourceFile : '',
        lineNumber:
          typeof record.lineNumber === 'number' ? record.lineNumber : 0,
        player,
        playerKey: player.toLowerCase(),
        eventType,
        message,
        date: typeof record.date === 'string' ? record.date : null,
        time: typeof record.time === 'string' ? record.time : null,
        timestamp:
          typeof record.timestamp === 'number' ? record.timestamp : null,
        timestampEstimated: record.timestampEstimated === true,
        level: typeof record.level === 'string' ? record.level : null,
      } satisfies LogEventRecord)
    }

    cursor.continue()
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('This browser does not support local browser storage.'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      const transaction = request.transaction

      if (!transaction) {
        reject(new Error('Could not start the local database upgrade.'))
        return
      }

      createSchema(database, transaction)
      migrateLegacyLogStore(database, transaction)
    }

    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      resolve(database)
    }

    request.onerror = () => {
      reject(request.error ?? new Error('Could not open local database.'))
    }
    request.onblocked = () => {
      reject(new Error('The local database is blocked by another tab.'))
    }
  })
}

export async function writeBatch<T extends object>(
  database: IDBDatabase,
  storeName: StoreName,
  records: T[],
): Promise<void> {
  if (records.length === 0) return

  const transaction = database.transaction(storeName, 'readwrite')
  const completed = transactionDone(transaction)
  const store = transaction.objectStore(storeName)

  for (const record of records) {
    store.put(record)
  }

  await completed
}

export async function getRecordsByIndex<T>(
  database: IDBDatabase,
  storeName: StoreName,
  indexName: string,
  query: IDBValidKey | IDBKeyRange,
): Promise<T[]> {
  const transaction = database.transaction(storeName, 'readonly')
  const completed = transactionDone(transaction)
  const request = transaction.objectStore(storeName).index(indexName).getAll(query)
  const records = await requestResult<T[]>(request)
  await completed
  return records
}

export async function removeImportData(
  database: IDBDatabase,
  importId: string,
): Promise<void> {
  const transaction = database.transaction(
    ['imports', ...IMPORT_DATA_STORES],
    'readwrite',
  )
  const completed = transactionDone(transaction)

  transaction.objectStore('imports').delete(importId)

  for (const storeName of IMPORT_DATA_STORES) {
    const request = transaction
      .objectStore(storeName)
      .index('byImportId')
      .openCursor(IDBKeyRange.only(importId))

    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      cursor.delete()
      cursor.continue()
    }
  }

  await completed
}

export async function correctStoredLogEvents(
  database: IDBDatabase,
  importId: string,
  sourceFile: string,
  offsetMs: number,
  invalidateEstimatedTimestamps = false,
): Promise<void> {
  if (offsetMs === 0 && !invalidateEstimatedTimestamps) return

  const transaction = database.transaction('logEvents', 'readwrite')
  const completed = transactionDone(transaction)
  const request = transaction
    .objectStore('logEvents')
    .index('bySourceFile')
    .openCursor(IDBKeyRange.only(sourceFile))

  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return

    const record = cursor.value as LogEventRecord

    if (
      record.importId === importId &&
      record.timestampEstimated &&
      (invalidateEstimatedTimestamps || record.timestamp !== null)
    ) {
      const timestamp = invalidateEstimatedTimestamps
        ? null
        : record.timestamp! - offsetMs

      cursor.update({
        ...record,
        timestamp,
        date: timestamp === null
          ? null
          : new Date(timestamp).toISOString().slice(0, 10),
      })
    }

    cursor.continue()
  }

  await completed
}

function deleteDatabase(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('This browser does not support local browser storage.'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => {
      reject(request.error ?? new Error('Could not delete the local database.'))
    }
    request.onblocked = () => {
      reject(new Error('The local database is still open in another tab.'))
    }
  })
}

export async function clearLocalImportDatabase(): Promise<void> {
  await deleteDatabase()
}

// Kept for compatibility: the viewer cleanup flow removes the complete local DB.
export async function deleteLocalImportData(_importId: string): Promise<void> {
  await deleteDatabase()
}
