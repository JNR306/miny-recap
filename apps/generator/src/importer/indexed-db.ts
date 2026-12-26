import type { LogEventRecord } from './database-types'

const DATABASE_NAME = 'miny-recap'
const DATABASE_VERSION = 6
export const BATCH_SIZE = 500

const SCHEMA = {
  imports: { keyPath: 'importId', indexes: [['byCreatedAt', 'createdAt']] },
  players: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byUuid', 'uuid'],
    ['byImportUuid', ['importId', 'uuid'], { unique: true }],
  ] },
  statistics: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byUuid', 'uuid'], ['byCategory', 'category'],
    ['byStatistic', 'statistic'], ['byValue', 'value'],
    ['byImportValue', ['importId', 'value']], ['byImportUuid', ['importId', 'uuid']],
    ['byImportStatistic', ['importId', 'statistic']], ['byImportCategory', ['importId', 'category']],
  ] },
  advancements: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byUuid', 'uuid'], ['byAdvancement', 'advancement'],
    ['byKind', 'kind'], ['byCompleted', 'completed'],
    ['byImportCompleted', ['importId', 'completed']], ['byImportUuid', ['importId', 'uuid']],
    ['byImportAdvancement', ['importId', 'advancement']], ['byImportKind', ['importId', 'kind']],
  ] },
  advancementCriteria: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byUuid', 'uuid'], ['byCriterion', 'criterion'],
    ['byImportUuid', ['importId', 'uuid']], ['byImportCriterion', ['importId', 'criterion']],
  ] },
  logEvents: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byImportPlayer', ['importId', 'playerKey']],
    ['byImportEventType', ['importId', 'eventType']],
    ['byImportTimestamp', ['importId', 'timestamp']], ['bySourceFile', 'sourceFile'],
  ] },
  sessions: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byPlayer', 'playerKey'],
    ['byImportPlayer', ['importId', 'playerKey']], ['byJoinedAt', 'joinedAt'],
    ['byImportJoinedAt', ['importId', 'joinedAt']], ['byStatus', 'status'],
    ['byImportStatus', ['importId', 'status']],
  ] },
  pageData: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byImportPlayer', ['importId', 'playerKey']],
    ['byImportPageType', ['importId', 'pageType']], ['byPageType', 'pageType'],
  ] },
  sourceFiles: { keyPath: 'id', indexes: [
    ['byImportId', 'importId'], ['byType', 'type'], ['byImportType', ['importId', 'type']],
  ] },
} satisfies Record<string, {
  keyPath: string
  indexes: [string, string | string[], IDBIndexParameters?][]
}>

export type StoreName = keyof typeof SCHEMA
const IMPORT_DATA_STORES = (Object.keys(SCHEMA).filter((name) => name !== 'imports')) as Exclude<StoreName, 'imports'>[]

export function createId(...parts: string[]): string {
  return JSON.stringify(parts)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction was aborted.'))
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'))
  })
}

function createSchema(database: IDBDatabase, transaction: IDBTransaction): void {
  for (const [name, definition] of Object.entries(SCHEMA) as [StoreName, typeof SCHEMA[StoreName]][]) {
    const store = database.objectStoreNames.contains(name)
      ? transaction.objectStore(name)
      : database.createObjectStore(name, { keyPath: definition.keyPath })

    for (const [index, keyPath, options] of definition.indexes) {
      if (!store.indexNames.contains(index)) store.createIndex(index, keyPath, options)
    }
  }
}

function migrateLegacyLogs(database: IDBDatabase, transaction: IDBTransaction): void {
  if (database.objectStoreNames.contains('logTokens')) database.deleteObjectStore('logTokens')
  if (!database.objectStoreNames.contains('logs')) return

  const oldStore = transaction.objectStore('logs')
  const target = transaction.objectStore('logEvents')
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
    if (player && (eventType === 'join' || eventType === 'leave') &&
      typeof record.id === 'string' && typeof record.importId === 'string') {
      target.put({
        id: record.id,
        importId: record.importId,
        sourceFile: typeof record.sourceFile === 'string' ? record.sourceFile : '',
        lineNumber: typeof record.lineNumber === 'number' ? record.lineNumber : 0,
        player,
        playerKey: player.toLowerCase(),
        eventType,
        message: typeof record.message === 'string' ? record.message :
          typeof record.raw === 'string' ? record.raw : `${player} ${eventType === 'join' ? 'joined' : 'left'} the game`,
        date: typeof record.date === 'string' ? record.date : null,
        time: typeof record.time === 'string' ? record.time : null,
        timestamp: typeof record.timestamp === 'number' ? record.timestamp : null,
        timestampEstimated: record.timestampEstimated === true,
        level: typeof record.level === 'string' ? record.level : null,
      } satisfies LogEventRecord)
    }
    cursor.continue()
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support local browser storage.'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!request.transaction) {
        reject(new Error('Could not start the local database upgrade.'))
        return
      }
      createSchema(database, request.transaction)
      migrateLegacyLogs(database, request.transaction)
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      resolve(database)
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open local database.'))
    request.onblocked = () => reject(new Error('The local database is blocked by another tab.'))
  })
}

export async function writeBatch<T extends object>(database: IDBDatabase, storeName: StoreName, records: T[]): Promise<void> {
  if (records.length === 0) return
  const transaction = database.transaction(storeName, 'readwrite')
  const completed = transactionDone(transaction)
  const store = transaction.objectStore(storeName)
  for (const record of records) store.put(record)
  await completed
}

export async function writeBatches<T extends object>(
  database: IDBDatabase,
  storeName: StoreName,
  records: T[],
): Promise<void> {
  for (let offset = 0; offset < records.length; offset += BATCH_SIZE) {
    await writeBatch(database, storeName, records.slice(offset, offset + BATCH_SIZE))
  }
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

export async function removeImportData(database: IDBDatabase, importId: string): Promise<void> {
  const transaction = database.transaction(['imports', ...IMPORT_DATA_STORES], 'readwrite')
  const completed = transactionDone(transaction)
  transaction.objectStore('imports').delete(importId)

  for (const name of IMPORT_DATA_STORES) {
    const request = transaction.objectStore(name).index('byImportId').openCursor(IDBKeyRange.only(importId))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      cursor.delete()
      cursor.continue()
    }
  }
  await completed
}

function deleteDatabase(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support local browser storage.'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('Could not delete the local database.'))
    request.onblocked = () => reject(new Error('The local database is still open in another tab.'))
  })
}

export async function clearLocalImportDatabase(): Promise<void> {
  await deleteDatabase()
}

export async function deleteLocalImportData(importId: string): Promise<void> {
  const database = await openDatabase()
  try {
    await removeImportData(database, importId)
  } finally {
    database.close()
  }
}
