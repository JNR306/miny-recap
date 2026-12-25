
import {
  reconstructPlayerSessions,
  type PlayerSessionRecord,
  type SessionEventInput,
} from './session-reconstruction'

export type ImportedFolderType = 'statistics' | 'advancements' | 'logs'

export interface ImportSelection {
  statistics: File[]
  advancements: File[]
  logs: File[]
}

export interface ImportProgress {
  message: string
  processedRecords: number
  totalFiles: number
  completedFiles: number
}

export interface LocalImportSummary {
  importId: string
  playerCount: number
  statisticsEntries: number
  advancementEntries: number
  advancementCriteria: number
  logEntries: number
  sessionCount: number
  matchedSessions: number
  openSessions: number
  unmatchedLeaves: number
  deduplicatedEvents: number
  sourceFiles: number
}

export interface PlayerRecord {
  id: string
  importId: string
  uuid: string
  statisticsFiles: number
  advancementFiles: number
}

export interface StatisticRecord {
  id: string
  importId: string
  uuid: string
  category: string
  statistic: string
  value: number
}

export interface AdvancementRecord {
  id: string
  importId: string
  uuid: string
  advancement: string
  kind: 'advancement' | 'recipe'
  completed: boolean
  criteria: Record<string, unknown>
}

export interface AdvancementCriterionRecord {
  id: string
  importId: string
  uuid: string
  advancement: string
  criterion: string
  value: unknown
}

export interface LogEntryRecord {
  id: string
  importId: string
  sourceFile: string
  lineNumber: number
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  timestampEstimated: boolean
  level: string | null
  player: string | null
  eventType: 'join' | 'leave' | null
}

export interface StoredImportSummary extends LocalImportSummary {
  createdAt: number
  completedAt: number | null
  status: 'importing' | 'complete'
}

type ImportRecord = StoredImportSummary

interface SourceFileRecord {
  id: string
  importId: string
  type: ImportedFolderType
  name: string
  path: string
  size: number
  lastModified: number
  compressed: boolean
  blob: Blob
}

interface ParsedLogLine {
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  timestampEstimated: boolean
  level: string | null
  player: string | null
  eventType: 'join' | 'leave' | null
}

const DATABASE_NAME = 'miny-recap'
const DATABASE_VERSION = 3
const BATCH_SIZE = 500

const STORE_NAMES = [
  'imports',
  'players',
  'statistics',
  'advancements',
  'advancementCriteria',
  'logs',
  'sessions',
  'sourceFiles',
] as const

type StoreName = (typeof STORE_NAMES)[number]

// Minecraft player identifiers can be UUID-shaped without following RFC version/variant bits.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function createId(...parts: string[]): string {
  return JSON.stringify(parts)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getFilePath(file: File): string {
  return (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
}

function getPlayerUuid(file: File): string {
  const match = file.name.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  )

  if (!match || !UUID_PATTERN.test(match[0])) {
    throw new Error(`Could not determine a valid player UUID from ${file.name}.`)
  }

  return match[0].toLowerCase()
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction was aborted.'))
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed.'))
  })
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support local browser storage.'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result

      if (!database.objectStoreNames.contains('imports')) {
        const store = database.createObjectStore('imports', { keyPath: 'importId' })
        store.createIndex('byCreatedAt', 'createdAt')
      }

      if (!database.objectStoreNames.contains('players')) {
        const store = database.createObjectStore('players', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byImportUuid', ['importId', 'uuid'], { unique: true })
      }

      if (!database.objectStoreNames.contains('statistics')) {
        const store = database.createObjectStore('statistics', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byCategory', 'category')
        store.createIndex('byStatistic', 'statistic')
        store.createIndex('byValue', 'value')
        store.createIndex('byImportValue', ['importId', 'value'])
        store.createIndex('byImportUuid', ['importId', 'uuid'])
        store.createIndex('byImportStatistic', ['importId', 'statistic'])
        store.createIndex('byImportCategory', ['importId', 'category'])
      }

      if (!database.objectStoreNames.contains('advancements')) {
        const store = database.createObjectStore('advancements', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byAdvancement', 'advancement')
        store.createIndex('byKind', 'kind')
        store.createIndex('byCompleted', 'completed')
        store.createIndex('byImportCompleted', ['importId', 'completed'])
        store.createIndex('byImportUuid', ['importId', 'uuid'])
        store.createIndex('byImportAdvancement', ['importId', 'advancement'])
        store.createIndex('byImportKind', ['importId', 'kind'])
      }

      if (!database.objectStoreNames.contains('advancementCriteria')) {
        const store = database.createObjectStore('advancementCriteria', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byCriterion', 'criterion')
        store.createIndex('byImportUuid', ['importId', 'uuid'])
        store.createIndex('byImportCriterion', ['importId', 'criterion'])
      }

      let logStore: IDBObjectStore

      if (!database.objectStoreNames.contains('logs')) {
        logStore = database.createObjectStore('logs', { keyPath: 'id' })
      } else {
        logStore = request.transaction!.objectStore('logs')
      }

      // Keep only the indexes used for log retrieval.
      const requiredLogIndexes: Record<string, string | string[]> = {
        byImportId: 'importId',
        bySourceFile: 'sourceFile',
        byImportTimestamp: ['importId', 'timestamp'],
        byImportPlayer: ['importId', 'player'],
        byImportEventType: ['importId', 'eventType'],
      }

      for (const indexName of Array.from(logStore.indexNames)) {
        if (!(indexName in requiredLogIndexes)) {
          logStore.deleteIndex(indexName)
        }
      }

      for (const [indexName, keyPath] of Object.entries(requiredLogIndexes)) {
        if (!logStore.indexNames.contains(indexName)) {
          logStore.createIndex(indexName, keyPath)
        }
      }

      // Older imports stored the same log line twice (raw and parsed message).
      // The original file Blob is retained in sourceFiles, so remove the extra
      // per-line copy while upgrading existing records.
      const logCursorRequest = logStore.openCursor()

      logCursorRequest.onsuccess = () => {
        const cursor = logCursorRequest.result
        if (!cursor) return

        const record = cursor.value as Record<string, unknown>

        if ('raw' in record) {
          const { raw: _raw, ...compactRecord } = record
          cursor.update(compactRecord)
        }

        cursor.continue()
      }

      // The old inverted token index was disproportionately large.
      // Search now scans the compact per-line records instead.
      if (database.objectStoreNames.contains('logTokens')) {
        database.deleteObjectStore('logTokens')
      }

      if (!database.objectStoreNames.contains('sourceFiles')) {
        const store = database.createObjectStore('sourceFiles', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byType', 'type')
        store.createIndex('byImportType', ['importId', 'type'])
      }

      if (!database.objectStoreNames.contains('sessions')) {
        const store = database.createObjectStore('sessions', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byPlayer', 'playerKey')
        store.createIndex('byImportPlayer', ['importId', 'playerKey'])
        store.createIndex('byJoinedAt', 'joinedAt')
        store.createIndex('byImportJoinedAt', ['importId', 'joinedAt'])
        store.createIndex('byStatus', 'status')
        store.createIndex('byImportStatus', ['importId', 'status'])
      }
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

async function writeBatch(
  database: IDBDatabase,
  storeName: StoreName,
  records: object[],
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

async function shiftEstimatedLogTimestamps(
  database: IDBDatabase,
  importId: string,
  sourceFile: string,
  offsetMs: number,
): Promise<void> {
  const transaction = database.transaction('logs', 'readwrite')
  const completed = transactionDone(transaction)

  const request = transaction
    .objectStore('logs')
    .index('bySourceFile')
    .openCursor(IDBKeyRange.only(sourceFile))

  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return

    const record = cursor.value as LogEntryRecord

    if (record.importId === importId && record.timestampEstimated && record.timestamp !== null) {
      const timestamp = record.timestamp - offsetMs
      const iso = new Date(timestamp).toISOString()

      cursor.update({
        ...record,
        timestamp,
        date: iso.slice(0, 10),
      })
    }

    cursor.continue()
  }

  await completed
}

async function removePartialImport(database: IDBDatabase, importId: string): Promise<void> {
  const transaction = database.transaction([...STORE_NAMES], 'readwrite')
  const completed = transactionDone(transaction)

  for (const storeName of STORE_NAMES) {
    const request = transaction.objectStore(storeName).openCursor()

    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return

      const value = cursor.value as { importId?: string }

      if (value.importId === importId) {
        cursor.delete()
      }

      cursor.continue()
    }
  }

  await completed
}

function createPlayerRecord(
  players: Map<string, PlayerRecord>,
  importId: string,
  uuid: string,
): PlayerRecord {
  let player = players.get(uuid)

  if (!player) {
    player = {
      id: createId(importId, uuid),
      importId,
      uuid,
      statisticsFiles: 0,
      advancementFiles: 0,
    }

    players.set(uuid, player)
  }

  return player
}

async function saveSourceFile(
  database: IDBDatabase,
  importId: string,
  type: ImportedFolderType,
  file: File,
): Promise<void> {
  const path = getFilePath(file)
  const compressed = type === 'logs' && file.name.toLowerCase().endsWith('.gz')

  const record: SourceFileRecord = {
    id: createId(importId, type, path),
    importId,
    type,
    name: file.name,
    path,
    size: file.size,
    lastModified: file.lastModified,
    compressed,
    blob: file.slice(0, file.size, file.type),
  }

  await writeBatch(database, 'sourceFiles', [record])
}

function parseJsonObject(content: string, fileName: string): Record<string, unknown> {
  let parsed: unknown

  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error(`${fileName}: The selected JSON file could not be parsed.`)
  }

  if (!isRecord(parsed)) {
    throw new Error(`${fileName}: Expected a JSON object at the file root.`)
  }

  return parsed
}

function tokenize(value: string): string[] {
  const matches = value.toLowerCase().match(/[\p{L}\p{N}_:.-]+/gu) ?? []
  return [...new Set(matches.filter((token) => token.length > 1))]
}

function parseTimestamp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 100_000_000_000 ? value : value * 1000
  }

  if (typeof value === 'string') {
    const timestamp = Date.parse(value)
    return Number.isNaN(timestamp) ? null : timestamp
  }

  return null
}

interface LogTimeContext {
  currentDate: string
  previousTimeSeconds: number | null
  usesModifiedDate: boolean
  usedFallbackDate: boolean
  sawExplicitDate: boolean
  rolloverCount: number
}

function getFileDate(file: File): string {
  return (
    file.name.match(/\d{4}-\d{2}-\d{2}/)?.[0] ??
    new Date(file.lastModified || Date.now()).toISOString().slice(0, 10)
  )
}

function getTimeSeconds(time: string): number | null {
  const match = time.match(/^(\d{2}):(\d{2}):(\d{2})$/)
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3])

  if (hours > 23 || minutes > 59 || seconds > 59) return null
  return hours * 3600 + minutes * 60 + seconds
}

function addOneDay(date: string): string {
  const nextDay = Date.parse(`${date}T00:00:00Z`) + 24 * 60 * 60 * 1000
  return new Date(nextDay).toISOString().slice(0, 10)
}

function createLogTimeContext(file: File): LogTimeContext {
  return {
    currentDate: getFileDate(file),
    previousTimeSeconds: null,
    usesModifiedDate: !/\d{4}-\d{2}-\d{2}/.test(file.name),
    usedFallbackDate: false,
    sawExplicitDate: false,
    rolloverCount: 0,
  }
}

function resolveLogTimestamp(
  parsed: ParsedLogLine,
  file: File,
  context: LogTimeContext,
): ParsedLogLine {
  if (parsed.timestamp !== null) {
    const iso = new Date(parsed.timestamp).toISOString()

    context.currentDate = iso.slice(0, 10)
    context.previousTimeSeconds = getTimeSeconds(iso.slice(11, 19))
    context.sawExplicitDate = true

    return {
      ...parsed,
      date: parsed.date ?? iso.slice(0, 10),
      time: parsed.time ?? iso.slice(11, 19),
      timestampEstimated: false,
    }
  }

  if (!parsed.time) return parsed

  const timeSeconds = getTimeSeconds(parsed.time)
  if (timeSeconds === null) return parsed

  const hasDateInFileName = /\d{4}-\d{2}-\d{2}/.test(file.name)
  const hasDateInLogLine = parsed.date !== null && !hasDateInFileName

  if (hasDateInLogLine) {
    context.currentDate = parsed.date!
    context.sawExplicitDate = true
  } else if (
    context.previousTimeSeconds !== null &&
    timeSeconds < context.previousTimeSeconds - 12 * 60 * 60
  ) {
    context.currentDate = addOneDay(context.currentDate)
    context.rolloverCount += 1
  }

  if (!hasDateInFileName && !hasDateInLogLine) {
    context.usedFallbackDate = true
  }

  context.previousTimeSeconds = timeSeconds

  const [year, month, day] = context.currentDate.split('-').map(Number)
  const [hours, minutes, seconds] = parsed.time.split(':').map(Number)

  const timestamp = Date.UTC(year!, month! - 1, day!, hours!, minutes!, seconds!)

  return {
    ...parsed,
    date: context.currentDate,
    timestamp,
    timestampEstimated: true,
  }
}

function compareLogFiles(a: File, b: File): number {
  const pathA = getFilePath(a)
  const pathB = getFilePath(b)

  const archivePattern = /(\d{4}-\d{2}-\d{2})-(\d+)\.log(?:\.gz)?$/i
  const archiveA = pathA.match(archivePattern)
  const archiveB = pathB.match(archivePattern)

  if (archiveA && archiveB) {
    return (
      archiveA[1]!.localeCompare(archiveB[1]!) ||
      Number(archiveA[2]) - Number(archiveB[2])
    )
  }

  if (archiveA) return -1
  if (archiveB) return 1

  const latestA = /(?:^|\/)latest\.log(?:\.gz)?$/i.test(pathA)
  const latestB = /(?:^|\/)latest\.log(?:\.gz)?$/i.test(pathB)

  if (latestA !== latestB) return latestA ? 1 : -1

  return a.lastModified - b.lastModified || pathA.localeCompare(pathB)
}

function getPlayerEvent(message: string): {
  player: string | null
  eventType: 'join' | 'leave' | null
} {
  const joinPatterns = [
    /(?:System chat:\s*)?([A-Za-z0-9_]{1,16}) joined the game/i,
    /([A-Za-z0-9_]{1,16}) joined server/i,
    /\[connected player\]\s*([A-Za-z0-9_]{1,16}).*has connected/i,
    /\[([A-Za-z0-9_]{1,16})\]\s*<->\s*InitialHandler has connected/i,
  ]

  for (const pattern of joinPatterns) {
    const match = message.match(pattern)
    if (match?.[1]) return { player: match[1], eventType: 'join' }
  }

  const leavePatterns = [
    /(?:System chat:\s*)?([A-Za-z0-9_]{1,16}) left the game/i,
    /\[connected player\]\s*([A-Za-z0-9_]{1,16}).*has disconnected/i,
    /\[([A-Za-z0-9_]{1,16})\]\s*disconnected with:/i,
    /([A-Za-z0-9_]{1,16}) disconnected from server/i,
  ]

  for (const pattern of leavePatterns) {
    const match = message.match(pattern)
    if (match?.[1]) return { player: match[1], eventType: 'leave' }
  }

  return { player: null, eventType: null }
}

function parseLogLine(raw: string, fileName: string): ParsedLogLine {
  let message = raw
  let structured: Record<string, unknown> | null = null

  if (raw.trimStart().startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw)

      if (isRecord(parsed)) {
        structured = parsed

        if (typeof parsed.log === 'string') {
          message = parsed.log.trimEnd()
        } else if (typeof parsed.message === 'string') {
          message = parsed.message
        } else if (typeof parsed.msg === 'string') {
          message = parsed.msg
        }
      }
    } catch {
      // Keep the original line. Some log formats contain JSON-like message fragments.
    }
  }

  let timestamp: number | null = null

  if (structured) {
    timestamp = parseTimestamp(structured.time ?? structured.timestamp)

    if (timestamp === null && isRecord(structured.instant)) {
      const epochSecond = structured.instant.epochSecond
      const nanoOfSecond = structured.instant.nanoOfSecond

      if (typeof epochSecond === 'number' && Number.isFinite(epochSecond)) {
        const nanos = typeof nanoOfSecond === 'number' ? nanoOfSecond : 0
        timestamp = epochSecond * 1000 + nanos / 1_000_000
      }
    }
  }

  if (timestamp === null) {
    const isoTimestamp = raw.match(
      /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})/,
    )?.[0]

    if (isoTimestamp) {
      timestamp = parseTimestamp(isoTimestamp)
    }
  }

  let date: string | null = null
  let time: string | null = null

  if (timestamp !== null) {
    const iso = new Date(timestamp).toISOString()
    date = iso.slice(0, 10)
    time = iso.slice(11, 19)
  } else {
    const forgeTimestamp = message.match(
      /\[(\d{2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(\d{4})\s+(\d{2}:\d{2}:\d{2})/i,
    )

    if (forgeTimestamp) {
      const monthNumbers: Record<string, string> = {
        jan: '01',
        feb: '02',
        mar: '03',
        apr: '04',
        may: '05',
        jun: '06',
        jul: '07',
        aug: '08',
        sep: '09',
        oct: '10',
        nov: '11',
        dec: '12',
      }

      const month = monthNumbers[forgeTimestamp[2]?.toLowerCase() ?? '']

      if (month && forgeTimestamp[1] && forgeTimestamp[3] && forgeTimestamp[4]) {
        date = `${forgeTimestamp[3]}-${month}-${forgeTimestamp[1]}`
        time = forgeTimestamp[4]
      }
    }

    if (time === null) {
      time = message.match(/\[(\d{2}:\d{2}:\d{2})(?:\.\d+)?\]/)?.[1] ?? null
    }

    if (date === null) {
      date = fileName.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null
    }
  }

  const level =
    (typeof structured?.level === 'string' ? structured.level : null) ??
    message.match(/\[(?:[^\]]*\/)?(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\]/i)?.[1]?.toUpperCase() ??
    null

  const event = getPlayerEvent(message)

  return {
    message,
    date,
    time,
    timestamp,
    timestampEstimated: false,
    level,
    player: event.player,
    eventType: event.eventType,
  }
}

function createLogTextStream(file: File): ReadableStream<string> {
  let byteStream = file.stream() as unknown as ReadableStream<Uint8Array>

  if (file.name.toLowerCase().endsWith('.gz')) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot decompress .gz log files. Please use a current browser.')
    }

    const decompressor = new DecompressionStream('gzip') as unknown as TransformStream<
      Uint8Array,
      Uint8Array
    >

    byteStream = byteStream.pipeThrough(decompressor)
  }

  const decoder = new TextDecoderStream() as unknown as TransformStream<Uint8Array, string>
  return byteStream.pipeThrough(decoder)
}

async function* readLines(stream: ReadableStream<string>): AsyncGenerator<string> {
  const reader = stream.getReader()
  let remainder = ''

  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break

      remainder += chunk.value
      let newlineIndex = remainder.indexOf('\n')

      while (newlineIndex !== -1) {
        let line = remainder.slice(0, newlineIndex)

        if (line.endsWith('\r')) line = line.slice(0, -1)

        yield line
        remainder = remainder.slice(newlineIndex + 1)
        newlineIndex = remainder.indexOf('\n')
      }
    }

    if (remainder.length > 0) {
      yield remainder.endsWith('\r') ? remainder.slice(0, -1) : remainder
    }
  } finally {
    reader.releaseLock()
  }
}

export async function importMinecraftData(
  selection: ImportSelection,
  onProgress?: (progress: ImportProgress) => void,
): Promise<LocalImportSummary> {
  if (selection.statistics.length === 0) {
    throw new Error('Select a valid Statistics folder before importing.')
  }

  const database = await openDatabase()
  const importId = crypto.randomUUID()

  const totalFiles =
    selection.statistics.length + selection.advancements.length + selection.logs.length

  const manifest: ImportRecord = {
    importId,
    createdAt: Date.now(),
    completedAt: null,
    status: 'importing',
    playerCount: 0,
    statisticsEntries: 0,
    advancementEntries: 0,
    advancementCriteria: 0,
    logEntries: 0,
    sessionCount: 0,
    matchedSessions: 0,
    openSessions: 0,
    unmatchedLeaves: 0,
    deduplicatedEvents: 0,
    sourceFiles: 0,
  }

  const players = new Map<string, PlayerRecord>()

  let statisticsEntries = 0
  let advancementEntries = 0
  let advancementCriteria = 0
  let logEntries = 0
  let sourceFiles = 0
  let completedFiles = 0

  const sessionEvents: SessionEventInput[] = []
  let sessionEventOrder = 0

  const report = (message: string) => {
    onProgress?.({
      message,
      processedRecords:
        statisticsEntries + advancementEntries + advancementCriteria + logEntries,
      totalFiles,
      completedFiles,
    })
  }

  try {
    await writeBatch(database, 'imports', [manifest])

    for (const file of selection.statistics) {
      report(`Importing statistics: ${file.name}`)

      const uuid = getPlayerUuid(file)
      const content = await file.text()
      const root = parseJsonObject(content, file.name)
      const stats = root.stats

      if (!isRecord(stats)) {
        throw new Error(`${file.name}: The required "stats" object is missing.`)
      }

      await saveSourceFile(database, importId, 'statistics', file)
      sourceFiles += 1

      createPlayerRecord(players, importId, uuid).statisticsFiles += 1

      let batch: StatisticRecord[] = []

      for (const [category, values] of Object.entries(stats)) {
        if (!isRecord(values)) continue

        for (const [statistic, value] of Object.entries(values)) {
          if (typeof value !== 'number' || !Number.isFinite(value)) continue

          batch.push({
            id: createId(importId, uuid, category, statistic),
            importId,
            uuid,
            category,
            statistic,
            value,
          })

          statisticsEntries += 1

          if (batch.length >= BATCH_SIZE) {
            await writeBatch(database, 'statistics', batch)
            batch = []
          }
        }
      }

      await writeBatch(database, 'statistics', batch)

      completedFiles += 1
      report(`Imported statistics file ${completedFiles} of ${totalFiles}.`)
    }

    for (const file of selection.advancements) {
      report(`Importing advancements: ${file.name}`)

      const uuid = getPlayerUuid(file)
      const content = await file.text()
      const root = parseJsonObject(content, file.name)

      await saveSourceFile(database, importId, 'advancements', file)
      sourceFiles += 1

      createPlayerRecord(players, importId, uuid).advancementFiles += 1

      let advancementBatch: AdvancementRecord[] = []
      let criteriaBatch: AdvancementCriterionRecord[] = []

      for (const [advancement, value] of Object.entries(root)) {
        if (advancement === 'DataVersion' || !isRecord(value) || !isRecord(value.criteria)) {
          continue
        }

        const criteria = value.criteria
        const kind = advancement.startsWith('minecraft:recipes/') ? 'recipe' : 'advancement'

        advancementBatch.push({
          id: createId(importId, uuid, advancement),
          importId,
          uuid,
          advancement,
          kind,
          completed: value.done === true,
          criteria,
        })

        advancementEntries += 1

        for (const [criterion, criterionValue] of Object.entries(criteria)) {
          criteriaBatch.push({
            id: createId(importId, uuid, advancement, criterion),
            importId,
            uuid,
            advancement,
            criterion,
            value: criterionValue,
          })

          advancementCriteria += 1

          if (criteriaBatch.length >= BATCH_SIZE) {
            await writeBatch(database, 'advancementCriteria', criteriaBatch)
            criteriaBatch = []
          }
        }

        if (advancementBatch.length >= BATCH_SIZE) {
          await writeBatch(database, 'advancements', advancementBatch)
          advancementBatch = []
        }
      }

      await writeBatch(database, 'advancements', advancementBatch)
      await writeBatch(database, 'advancementCriteria', criteriaBatch)

      completedFiles += 1
      report(`Imported advancements file ${completedFiles} of ${totalFiles}.`)
    }

    const sortedLogFiles = [...selection.logs].sort(compareLogFiles)

    for (const [fileIndex, file] of sortedLogFiles.entries()) {
      report(`Importing server log: ${file.name}`)

      await saveSourceFile(database, importId, 'logs', file)
      sourceFiles += 1

      const sourceFile = getFilePath(file)
      const stream = createLogTextStream(file)

      let lineNumber = 0
      let logBatch: LogEntryRecord[] = []

      const timeContext = createLogTimeContext(file)
      const fileSessionEvents: SessionEventInput[] = []

      for await (const rawLine of readLines(stream)) {
        lineNumber += 1

        if (rawLine.trim().length === 0) continue

        const parsed = resolveLogTimestamp(
          parseLogLine(rawLine, file.name),
          file,
          timeContext,
        )

        const logId = createId(importId, String(fileIndex), String(lineNumber))

        logBatch.push({
          id: logId,
          importId,
          sourceFile,
          lineNumber,
          ...parsed,
        })

        if (parsed.player && parsed.eventType) {
          const sessionEvent: SessionEventInput = {
            id: logId,
            player: parsed.player,
            eventType: parsed.eventType,
            timestamp: parsed.timestamp,
            timestampEstimated: parsed.timestampEstimated,
            order: sessionEventOrder,
            message: parsed.message,
          }

          sessionEvents.push(sessionEvent)
          fileSessionEvents.push(sessionEvent)
          sessionEventOrder += 1
        }

        logEntries += 1

        if (logBatch.length >= BATCH_SIZE) {
          await writeBatch(database, 'logs', logBatch)
          logBatch = []

          if (lineNumber % 5000 === 0) {
            report(`Reading ${file.name}: ${lineNumber.toLocaleString()} lines processed.`)
          }
        }
      }

      await writeBatch(database, 'logs', logBatch)

      if (
        timeContext.usesModifiedDate &&
        timeContext.usedFallbackDate &&
        !timeContext.sawExplicitDate &&
        timeContext.rolloverCount > 0
      ) {
        const offsetMs = timeContext.rolloverCount * 24 * 60 * 60 * 1000

        for (const event of fileSessionEvents) {
          if (event.timestamp !== null && event.timestampEstimated) {
            event.timestamp -= offsetMs
          }
        }

        await shiftEstimatedLogTimestamps(database, importId, sourceFile, offsetMs)
      }

      completedFiles += 1
      report(`Imported log file ${completedFiles} of ${totalFiles}.`)
    }

    report('Matching player logins and logouts...')

    const sessionResult = reconstructPlayerSessions(importId, sessionEvents)

    for (let offset = 0; offset < sessionResult.sessions.length; offset += BATCH_SIZE) {
      await writeBatch(
        database,
        'sessions',
        sessionResult.sessions.slice(offset, offset + BATCH_SIZE),
      )
    }

    await writeBatch(database, 'players', [...players.values()])

    const summary: LocalImportSummary = {
      importId,
      playerCount: players.size,
      statisticsEntries,
      advancementEntries,
      advancementCriteria,
      logEntries,
      sessionCount: sessionResult.sessions.length,
      matchedSessions: sessionResult.matchedSessions,
      openSessions: sessionResult.openSessions,
      unmatchedLeaves: sessionResult.unmatchedLeaves,
      deduplicatedEvents: sessionResult.deduplicatedEvents,
      sourceFiles,
    }

    await writeBatch(database, 'imports', [
      {
        ...summary,
        createdAt: manifest.createdAt,
        completedAt: Date.now(),
        status: 'complete',
      } satisfies ImportRecord,
    ])

    report('Import completed. All data is stored locally.')
    return summary
  } catch (error) {
    try {
      await removePartialImport(database, importId)
    } catch {
      // Preserve the original import error if cleanup also fails.
    }

    throw error
  } finally {
    database.close()
  }
}

export async function getPlayerStatistics(
  importId: string,
  uuid: string,
): Promise<StatisticRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('statistics', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('statistics')
      .index('byImportUuid')
      .getAll(IDBKeyRange.only([importId, uuid.toLowerCase()]))

    const records = await requestResult<StatisticRecord[]>(request)
    await completed

    return records
  } finally {
    database.close()
  }
}

export async function getPlayerAdvancements(
  importId: string,
  uuid: string,
): Promise<AdvancementRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('advancements', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('advancements')
      .index('byImportUuid')
      .getAll(IDBKeyRange.only([importId, uuid.toLowerCase()]))

    const records = await requestResult<AdvancementRecord[]>(request)
    await completed

    return records
  } finally {
    database.close()
  }
}

export async function searchLogEntries(
  importId: string,
  query: string,
  limit = 100,
): Promise<LogEntryRecord[]> {
  const tokens = tokenize(query)

  if (tokens.length === 0) return []

  const database = await openDatabase()

  try {
    const transaction = database.transaction('logs', 'readonly')
    const completed = transactionDone(transaction)
    const index = transaction.objectStore('logs').index('byImportId')
    const matchingRecords: LogEntryRecord[] = []

    await new Promise<void>((resolve, reject) => {
      const request = index.openCursor(IDBKeyRange.only(importId))

      request.onerror = () =>
        reject(request.error ?? new Error('Could not search log entries.'))

      request.onsuccess = () => {
        const cursor = request.result

        if (!cursor) {
          resolve()
          return
        }

        const record = cursor.value as LogEntryRecord
        const searchableMessage = record.message.toLowerCase()

        if (tokens.every((token) => searchableMessage.includes(token))) {
          matchingRecords.push(record)
        }

        cursor.continue()
      }
    })

    await completed

    return matchingRecords
      .sort((a, b) => {
        const aTime = a.timestamp ?? 0
        const bTime = b.timestamp ?? 0
        return aTime - bTime || a.lineNumber - b.lineNumber
      })
      .slice(0, Math.max(1, limit))
  } finally {
    database.close()
  }
}

export async function getPlayerSessions(
  importId: string,
  playerName: string,
): Promise<PlayerSessionRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('sessions', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('sessions')
      .index('byImportPlayer')
      .getAll(IDBKeyRange.only([importId, playerName.trim().toLowerCase()]))

    const records = await requestResult<PlayerSessionRecord[]>(request)
    await completed

    return records.sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0))
  } finally {
    database.close()
  }
}

export async function getImportSessions(importId: string): Promise<PlayerSessionRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('sessions', 'readonly')
    const completed = transactionDone(transaction)
    const request = transaction.objectStore('sessions').index('byImportId').getAll(importId)

    const records = await requestResult<PlayerSessionRecord[]>(request)
    await completed

    return records.sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0))
  } finally {
    database.close()
  }
}

export async function getLatestLocalImport(): Promise<StoredImportSummary | null> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('imports', 'readonly')
    const completed = transactionDone(transaction)
    const request = transaction.objectStore('imports').getAll()

    const imports = await requestResult<StoredImportSummary[]>(request)
    await completed

    const latestImport = imports
      .filter((record) => record.status === 'complete')
      .sort((a, b) => b.createdAt - a.createdAt)[0]

    if (!latestImport) return null

    return {
      ...latestImport,
      sessionCount: latestImport.sessionCount ?? 0,
      matchedSessions: latestImport.matchedSessions ?? 0,
      openSessions: latestImport.openSessions ?? 0,
      unmatchedLeaves: latestImport.unmatchedLeaves ?? 0,
      deduplicatedEvents: latestImport.deduplicatedEvents ?? 0,
    }
  } finally {
    database.close()
  }
}
