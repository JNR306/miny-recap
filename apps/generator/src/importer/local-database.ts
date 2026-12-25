import {
  generatePlayerPageData,
} from '../analyzer/player-page-generator'

import type {
  PlayerPageIdentity,
  PlayerPageType,
  StoredPlayerPageData,
} from '../../../../packages/schemas/src/pages'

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
  pagePlayerCount: number
  generatedPageCount: number
  statisticsEntries: number
  advancementEntries: number
  advancementCriteria: number
  logEntries: number
  logEventCount: number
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
  playerName: string | null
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

export interface LogEventRecord {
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

export interface StoredImportSummary extends LocalImportSummary {
  createdAt: number
  completedAt: number | null
  status: 'importing' | 'matching' | 'complete'
}

export interface UnmatchedPlayerIdentity {
  uuid: string
  suggestedNames: string[]
}

export interface PreparedImportResult {
  summary: LocalImportSummary
  unmatchedPlayers: UnmatchedPlayerIdentity[]
  availablePlayerNames: string[]
}

export type PlayerNameAssignments = Record<string, string>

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

export interface LogEntryRecord extends ParsedLogLine {
  id: string
  importId: string
  sourceFile: string
  lineNumber: number
}

const DATABASE_NAME = 'miny-recap'
const DATABASE_VERSION = 5
const BATCH_SIZE = 500

const STORE_NAMES = [
  'imports',
  'players',
  'statistics',
  'advancements',
  'advancementCriteria',
  'logEvents',
  'sessions',
  'pageData',
  'sourceFiles',
] as const

type StoreName = (typeof STORE_NAMES)[number]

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
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed.'))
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
    return Promise.reject(
      new Error('This browser does not support local browser storage.'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result

      if (!database.objectStoreNames.contains('imports')) {
        const store = database.createObjectStore('imports', {
          keyPath: 'importId',
        })
        store.createIndex('byCreatedAt', 'createdAt')
      }

      if (!database.objectStoreNames.contains('players')) {
        const store = database.createObjectStore('players', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byImportUuid', ['importId', 'uuid'], {
          unique: true,
        })
      }

      if (!database.objectStoreNames.contains('statistics')) {
        const store = database.createObjectStore('statistics', {
          keyPath: 'id',
        })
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
        const store = database.createObjectStore('advancements', {
          keyPath: 'id',
        })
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
        const store = database.createObjectStore('advancementCriteria', {
          keyPath: 'id',
        })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byUuid', 'uuid')
        store.createIndex('byCriterion', 'criterion')
        store.createIndex('byImportUuid', ['importId', 'uuid'])
        store.createIndex('byImportCriterion', ['importId', 'criterion'])
      }

      if (!database.objectStoreNames.contains('logEvents')) {
        const store = database.createObjectStore('logEvents', {
          keyPath: 'id',
        })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byImportPlayer', ['importId', 'playerKey'])
        store.createIndex('byImportEventType', ['importId', 'eventType'])
        store.createIndex('byImportTimestamp', ['importId', 'timestamp'])
        store.createIndex('bySourceFile', 'sourceFile')
      }

      if (!database.objectStoreNames.contains('sessions')) {
        const store = database.createObjectStore('sessions', {
          keyPath: 'id',
        })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byPlayer', 'playerKey')
        store.createIndex('byImportPlayer', ['importId', 'playerKey'])
        store.createIndex('byJoinedAt', 'joinedAt')
        store.createIndex('byImportJoinedAt', ['importId', 'joinedAt'])
        store.createIndex('byStatus', 'status')
        store.createIndex('byImportStatus', ['importId', 'status'])
      }

      if (!database.objectStoreNames.contains('pageData')) {
        const store = database.createObjectStore('pageData', {
          keyPath: 'id',
        })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byImportPlayer', ['importId', 'playerKey'])
        store.createIndex('byImportPageType', ['importId', 'pageType'])
        store.createIndex('byPageType', 'pageType')
      }

      if (!database.objectStoreNames.contains('sourceFiles')) {
        const store = database.createObjectStore('sourceFiles', {
          keyPath: 'id',
        })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byType', 'type')
        store.createIndex('byImportType', ['importId', 'type'])
      }

      if (database.objectStoreNames.contains('logTokens')) {
        database.deleteObjectStore('logTokens')
      }

      if (database.objectStoreNames.contains('logs')) {
        const oldLogStore = request.transaction!.objectStore('logs')

        const cursorRequest = oldLogStore.openCursor()

        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result

          if (!cursor) {
            database.deleteObjectStore('logs')
            return
          }

          const record = cursor.value as Record<string, unknown>
          const player =
            typeof record.player === 'string' ? record.player : null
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

            request.transaction!.objectStore('logEvents').put({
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
    }

    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      resolve(database)
    }

    request.onerror = () =>
      reject(request.error ?? new Error('Could not open local database.'))
    request.onblocked = () =>
      reject(new Error('The local database is blocked by another tab.'))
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

async function removePartialImport(
  database: IDBDatabase,
  importId: string,
): Promise<void> {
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
      playerName: null,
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
  const compressed =
    type === 'logs' && file.name.toLowerCase().endsWith('.gz')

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

function parseJsonObject(
  content: string,
  fileName: string,
): Record<string, unknown> {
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

interface LogSourceMetadata {
  name: string
  lastModified: number
  path: string
}

function getFileDate(file: LogSourceMetadata): string {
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
  const nextDay =
    Date.parse(`${date}T00:00:00Z`) + 24 * 60 * 60 * 1000

  return new Date(nextDay).toISOString().slice(0, 10)
}

function createLogTimeContext(file: LogSourceMetadata): LogTimeContext {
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
  file: LogSourceMetadata,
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

  const timestamp = Date.UTC(
    year!,
    month! - 1,
    day!,
    hours!,
    minutes!,
    seconds!,
  )

  return {
    ...parsed,
    date: context.currentDate,
    timestamp,
    timestampEstimated: true,
  }
}

function compareLogSources(
  a: LogSourceMetadata,
  b: LogSourceMetadata,
): number {
  const archivePattern = /(\d{4}-\d{2}-\d{2})-(\d+)\.log(?:\.gz)?$/i
  const archiveA = a.path.match(archivePattern)
  const archiveB = b.path.match(archivePattern)

  if (archiveA && archiveB) {
    return (
      archiveA[1]!.localeCompare(archiveB[1]!) ||
      Number(archiveA[2]) - Number(archiveB[2])
    )
  }

  if (archiveA) return -1
  if (archiveB) return 1

  const latestA = /(?:^|\/)latest\.log(?:\.gz)?$/i.test(a.path)
  const latestB = /(?:^|\/)latest\.log(?:\.gz)?$/i.test(b.path)

  if (latestA !== latestB) return latestA ? 1 : -1

  return a.lastModified - b.lastModified || a.path.localeCompare(b.path)
}

function compareLogFiles(a: File, b: File): number {
  return compareLogSources(
    {
      name: a.name,
      lastModified: a.lastModified,
      path: getFilePath(a),
    },
    {
      name: b.name,
      lastModified: b.lastModified,
      path: getFilePath(b),
    },
  )
}

function getPlayerEvent(message: string): {
  player: string | null
  eventType: 'join' | 'leave' | null
} {
  const joinPatterns = [
    /(?:System chat:\s*)?([A-Za-z0-9_.]{1,32}) joined the game/i,
    /([A-Za-z0-9_.]{1,32}) joined server/i,
    /\[connected player\]\s*([A-Za-z0-9_.]{1,32}).*has connected/i,
    /\[([A-Za-z0-9_.]{1,32})\]\s*<->\s*InitialHandler has connected/i,
  ]

  for (const pattern of joinPatterns) {
    const match = message.match(pattern)

    if (match?.[1]) {
      return {
        player: match[1],
        eventType: 'join',
      }
    }
  }

  const leavePatterns = [
    /(?:System chat:\s*)?([A-Za-z0-9_.]{1,32}) left the game/i,
    /\[connected player\]\s*([A-Za-z0-9_.]{1,32}).*has disconnected/i,
    /\[([A-Za-z0-9_.]{1,32})\]\s*disconnected with:/i,
    /([A-Za-z0-9_.]{1,32}) disconnected from server/i,
  ]

  for (const pattern of leavePatterns) {
    const match = message.match(pattern)

    if (match?.[1]) {
      return {
        player: match[1],
        eventType: 'leave',
      }
    }
  }

  return {
    player: null,
    eventType: null,
  }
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
      // Keep the original line if it contains JSON-like message fragments.
    }
  }

  let timestamp: number | null = null

  if (structured) {
    timestamp = parseTimestamp(structured.time ?? structured.timestamp)

    if (timestamp === null && isRecord(structured.instant)) {
      const epochSecond = structured.instant.epochSecond
      const nanoOfSecond = structured.instant.nanoOfSecond

      if (typeof epochSecond === 'number' && Number.isFinite(epochSecond)) {
        const nanos =
          typeof nanoOfSecond === 'number' ? nanoOfSecond : 0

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
      time =
        message.match(/\[(\d{2}:\d{2}:\d{2})(?:\.\d+)?\]/)?.[1] ?? null
    }

    if (date === null) {
      date = fileName.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null
    }
  }

  const level =
    (typeof structured?.level === 'string' ? structured.level : null) ??
    message
      .match(/\[(?:[^\]]*\/)?(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\]/i)?.[1]
      ?.toUpperCase() ??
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

function createLogTextStream(
  blob: Blob,
  compressed: boolean,
): ReadableStream<string> {
  let byteStream = blob.stream() as unknown as ReadableStream<Uint8Array>

  if (compressed) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error(
        'This browser cannot decompress .gz log files. Please use a current browser.',
      )
    }

    const decompressor = new DecompressionStream(
      'gzip',
    ) as unknown as TransformStream<Uint8Array, Uint8Array>

    byteStream = byteStream.pipeThrough(decompressor)
  }

  const decoder = new TextDecoderStream() as unknown as TransformStream<
    Uint8Array,
    string
  >

  return byteStream.pipeThrough(decoder)
}

async function* readLines(
  stream: ReadableStream<string>,
): AsyncGenerator<string> {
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

        if (line.endsWith('\r')) {
          line = line.slice(0, -1)
        }

        yield line

        remainder = remainder.slice(newlineIndex + 1)
        newlineIndex = remainder.indexOf('\n')
      }
    }

    if (remainder.length > 0) {
      yield remainder.endsWith('\r')
        ? remainder.slice(0, -1)
        : remainder
    }
  } finally {
    reader.releaseLock()
  }
}

function normalizePlayerName(name: string): string {
  return name.trim().toLocaleLowerCase('en-US')
}

function getLogUuidNamePair(message: string): { uuid: string; name: string } | null {
  const uuidPattern =
    '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'

  const patterns = [
    new RegExp(
      `UUID of player\\s+([A-Za-z0-9_]{1,16})\\s+is\\s+${uuidPattern}`,
      'i',
    ),
    new RegExp(
      `Floodgate player logged in as\\s+(.+?)\\s+joined\\s+\\(UUID:\\s*${uuidPattern}\\)`,
      'i',
    ),
  ]

  for (const pattern of patterns) {
    const match = message.match(pattern)
    const name = match?.[1]?.trim()
    const uuid = match?.[2]

    if (name && uuid && name.length <= 32) {
      return {
        name,
        uuid: uuid.toLowerCase(),
      }
    }
  }

  return null
}

function addUuidNameObservation(
  uuidToNames: Map<string, Map<string, string>>,
  nameToUuids: Map<string, Set<string>>,
  uuid: string,
  name: string,
): void {
  const normalizedName = normalizePlayerName(name)
  if (!normalizedName) return

  const names = uuidToNames.get(uuid) ?? new Map<string, string>()
  names.set(normalizedName, name.trim())
  uuidToNames.set(uuid, names)

  const uuids = nameToUuids.get(normalizedName) ?? new Set<string>()
  uuids.add(uuid)
  nameToUuids.set(normalizedName, uuids)
}

function createPageIdentities(
  players: PlayerRecord[],
  events: LogEventRecord[],
): PlayerPageIdentity[] {
  const identities = new Map<string, PlayerPageIdentity>()
  const matchedNameKeys = new Set<string>()

  for (const player of players) {
    const name = player.playerName?.trim() || null

    identities.set(`uuid:${player.uuid}`, {
      key: `uuid:${player.uuid}`,
      uuid: player.uuid,
      name,
    })

    if (name) matchedNameKeys.add(normalizePlayerName(name))
  }

  for (const event of events) {
    const playerKey = normalizePlayerName(event.player)
    const identityKey = `name:${playerKey}`

    if (!matchedNameKeys.has(playerKey) && !identities.has(identityKey)) {
      identities.set(identityKey, {
        key: identityKey,
        uuid: null,
        name: event.player,
      })
    }
  }

  return [...identities.values()]
}

async function getRecordsByIndex<T>(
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

function createUniqueAutomaticMatches(
  players: PlayerRecord[],
  uuidToNames: Map<string, Map<string, string>>,
  nameToUuids: Map<string, Set<string>>,
): void {
  for (const player of players) {
    const observedNames = uuidToNames.get(player.uuid)
    if (!observedNames || observedNames.size !== 1) continue

    const [normalizedName, displayName] = [...observedNames.entries()][0]!
    const observedUuids = nameToUuids.get(normalizedName)

    // Only assign names that identify exactly one UUID in the imported logs.
    if (observedUuids?.size === 1 && observedUuids.has(player.uuid)) {
      player.playerName = displayName
    }
  }
}

async function shiftEstimatedLogTimestamps(
  database: IDBDatabase,
  importId: string,
  sourceFile: string,
  offsetMs: number,
): Promise<void> {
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
      record.timestamp !== null
    ) {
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

export async function importMinecraftData(
  selection: ImportSelection,
  onProgress?: (progress: ImportProgress) => void,
): Promise<PreparedImportResult> {
  if (selection.statistics.length === 0) {
    throw new Error('Select a valid Statistics folder before importing.')
  }

  const database = await openDatabase()
  const importId = crypto.randomUUID()

  const totalFiles =
    selection.statistics.length +
    selection.advancements.length +
    selection.logs.length

  const manifest: ImportRecord = {
    importId,
    createdAt: Date.now(),
    completedAt: null,
    status: 'importing',
    playerCount: 0,
    pagePlayerCount: 0,
    generatedPageCount: 0,
    statisticsEntries: 0,
    advancementEntries: 0,
    advancementCriteria: 0,
    logEntries: 0,
    logEventCount: 0,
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
  const uuidToNames = new Map<string, Map<string, string>>()
  const nameToUuids = new Map<string, Set<string>>()
  const observedPlayerNames = new Map<string, string>()
  let sessionEventOrder = 0

  const report = (message: string) => {
    onProgress?.({
      message,
      processedRecords:
        statisticsEntries +
        advancementEntries +
        advancementCriteria +
        logEntries,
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
        if (
          advancement === 'DataVersion' ||
          !isRecord(value) ||
          !isRecord(value.criteria)
        ) {
          continue
        }

        const criteria = value.criteria
        const kind = advancement.startsWith('minecraft:recipes/')
          ? 'recipe'
          : 'advancement'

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
      const compressed = file.name.toLowerCase().endsWith('.gz')
      const stream = createLogTextStream(file, compressed)

      let lineNumber = 0
      let eventBatch: LogEventRecord[] = []

      const timeContext = createLogTimeContext({
        name: file.name,
        lastModified: file.lastModified,
        path: sourceFile,
      })

      const fileSessionEvents: SessionEventInput[] = []

      for await (const rawLine of readLines(stream)) {
        lineNumber += 1
        if (rawLine.trim().length === 0) continue

        const parsed = resolveLogTimestamp(
          parseLogLine(rawLine, file.name),
          {
            name: file.name,
            lastModified: file.lastModified,
            path: sourceFile,
          },
          timeContext,
        )

        const logId = createId(
          importId,
          String(fileIndex),
          String(lineNumber),
        )

        const uuidNamePair = getLogUuidNamePair(parsed.message)
        if (uuidNamePair) {
          addUuidNameObservation(
            uuidToNames,
            nameToUuids,
            uuidNamePair.uuid,
            uuidNamePair.name,
          )
          observedPlayerNames.set(
            normalizePlayerName(uuidNamePair.name),
            uuidNamePair.name,
          )
        }

        if (parsed.player) {
          observedPlayerNames.set(
            normalizePlayerName(parsed.player),
            parsed.player,
          )
        }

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

          eventBatch.push({
            id: logId,
            importId,
            sourceFile,
            lineNumber,
            player: parsed.player,
            playerKey: parsed.player.toLowerCase(),
            eventType: parsed.eventType,
            message: parsed.message,
            date: parsed.date,
            time: parsed.time,
            timestamp: parsed.timestamp,
            timestampEstimated: parsed.timestampEstimated,
            level: parsed.level,
          })

          if (eventBatch.length >= BATCH_SIZE) {
            await writeBatch(database, 'logEvents', eventBatch)
            eventBatch = []
          }
        }

        logEntries += 1

        if (lineNumber % 5000 === 0) {
          report(
            `Reading ${file.name}: ${lineNumber.toLocaleString()} lines processed.`,
          )
        }
      }

      await writeBatch(database, 'logEvents', eventBatch)

      if (
        timeContext.usesModifiedDate &&
        timeContext.usedFallbackDate &&
        !timeContext.sawExplicitDate &&
        timeContext.rolloverCount > 0
      ) {
        const offsetMs =
          timeContext.rolloverCount * 24 * 60 * 60 * 1000

        for (const event of fileSessionEvents) {
          if (event.timestamp !== null && event.timestampEstimated) {
            event.timestamp -= offsetMs
          }
        }

        await shiftEstimatedLogTimestamps(
          database,
          importId,
          sourceFile,
          offsetMs,
        )
      }

      completedFiles += 1
      report(`Imported log file ${completedFiles} of ${totalFiles}.`)
    }

    report('Matching player logins and logouts...')

    const sessionResult = reconstructPlayerSessions(
      importId,
      sessionEvents,
    )

    for (
      let offset = 0;
      offset < sessionResult.sessions.length;
      offset += BATCH_SIZE
    ) {
      await writeBatch(
        database,
        'sessions',
        sessionResult.sessions.slice(offset, offset + BATCH_SIZE),
      )
    }

    const playerRecords = [...players.values()]
    createUniqueAutomaticMatches(playerRecords, uuidToNames, nameToUuids)
    await writeBatch(database, 'players', playerRecords)

    const availablePlayerNames = [...observedPlayerNames.entries()]
      .filter(([normalizedName]) =>
        !playerRecords.some(
          (player) =>
            player.playerName &&
            normalizePlayerName(player.playerName) === normalizedName,
        ),
      )
      .map(([, displayName]) => displayName)
      .sort((a, b) => a.localeCompare(b))

    const unmatchedPlayers: UnmatchedPlayerIdentity[] = playerRecords
      .filter((player) => !player.playerName)
      .map((player) => ({
        uuid: player.uuid,
        suggestedNames: availablePlayerNames,
      }))

    const summary: LocalImportSummary = {
      importId,
      playerCount: playerRecords.length,
      pagePlayerCount: 0,
      generatedPageCount: 0,
      statisticsEntries,
      advancementEntries,
      advancementCriteria,
      logEntries,
      logEventCount: sessionEvents.length,
      sessionCount: sessionResult.sessions.length,
      matchedSessions: sessionResult.matchedSessions,
      openSessions: sessionResult.openSessions,
      unmatchedLeaves: sessionResult.unmatchedLeaves,
      deduplicatedEvents: sessionResult.deduplicatedEvents,
      sourceFiles,
    }

    // Keep the import pending until all remaining UUIDs have a confirmed name
    // and the player page datasets have been generated.
    await writeBatch(database, 'imports', [
      {
        ...summary,
        createdAt: manifest.createdAt,
        completedAt: null,
        status: 'matching',
      } satisfies ImportRecord,
    ])

    report(
      unmatchedPlayers.length > 0
        ? `Found ${unmatchedPlayers.length} player UUIDs that need a name assignment.`
        : 'Player names were matched locally. Preparing page analysis...',
    )

    return {
      summary,
      unmatchedPlayers,
      availablePlayerNames,
    }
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

export async function completePlayerMatching(
  importId: string,
  assignments: PlayerNameAssignments,
  onProgress?: (progress: ImportProgress) => void,
): Promise<LocalImportSummary> {
  const database = await openDatabase()

  try {
    const importTransaction = database.transaction('imports', 'readonly')
    const importCompleted = transactionDone(importTransaction)
    const importRequest = importTransaction.objectStore('imports').get(importId)
    const manifest = await requestResult<ImportRecord | undefined>(importRequest)
    await importCompleted

    if (!manifest || manifest.status === 'complete') {
      throw new Error('The pending import could not be found or is already complete.')
    }

    const players = await getRecordsByIndex<PlayerRecord>(
      database,
      'players',
      'byImportId',
      importId,
    )

    if (players.length === 0) {
      throw new Error('No UUID-based players were found for this import.')
    }

    const resolvedPlayers = players.map((player) => {
      const assignedName = assignments[player.uuid]
      const playerName = assignedName?.trim() || player.playerName?.trim() || ''

      if (!playerName) {
        throw new Error(`Please assign a player name to UUID ${player.uuid}.`)
      }

      if (playerName.length > 32) {
        throw new Error(`The player name for UUID ${player.uuid} is too long.`)
      }

      return {
        ...player,
        playerName,
      }
    })

    const nameOwners = new Map<string, string>()
    for (const player of resolvedPlayers) {
      const normalizedName = normalizePlayerName(player.playerName!)
      const existingUuid = nameOwners.get(normalizedName)

      if (existingUuid && existingUuid !== player.uuid) {
        throw new Error(
          `The name "${player.playerName}" is assigned to more than one UUID. Each UUID must have a unique player name.`,
        )
      }

      nameOwners.set(normalizedName, player.uuid)
    }

    await writeBatch(database, 'players', resolvedPlayers)

    const logEvents = await getRecordsByIndex<LogEventRecord>(
      database,
      'logEvents',
      'byImportId',
      importId,
    )

    const pageIdentities = createPageIdentities(resolvedPlayers, logEvents)
    const totalFiles = manifest.sourceFiles

    onProgress?.({
      message: `Generating page data for ${pageIdentities.length} player identities...`,
      processedRecords: 0,
      totalFiles,
      completedFiles: totalFiles,
    })

    const pageRecords = await generatePlayerPageData(
      database,
      importId,
      pageIdentities,
      (completed, total, identity) => {
        onProgress?.({
          message: `Generating pages for ${identity.name ?? identity.uuid}: ${completed} of ${total} identities completed.`,
          processedRecords: completed,
          totalFiles: total,
          completedFiles: completed,
        })
      },
    )

    for (let offset = 0; offset < pageRecords.length; offset += BATCH_SIZE) {
      await writeBatch(
        database,
        'pageData',
        pageRecords.slice(offset, offset + BATCH_SIZE),
      )
    }

    const summary: LocalImportSummary = {
      ...manifest,
      pagePlayerCount: pageIdentities.length,
      generatedPageCount: pageRecords.length,
    }

    await writeBatch(database, 'imports', [
      {
        ...summary,
        createdAt: manifest.createdAt,
        completedAt: Date.now(),
        status: 'complete',
      } satisfies ImportRecord,
    ])

    onProgress?.({
      message: `Analysis complete. Generated ${pageRecords.length.toLocaleString()} page datasets for ${pageIdentities.length.toLocaleString()} player identities.`,
      processedRecords: pageIdentities.length,
      totalFiles: pageIdentities.length,
      completedFiles: pageIdentities.length,
    })

    return summary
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
      .getAll(
        IDBKeyRange.only([importId, playerName.trim().toLowerCase()]),
      )

    const records = await requestResult<PlayerSessionRecord[]>(request)
    await completed

    return records.sort(
      (a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0),
    )
  } finally {
    database.close()
  }
}

export async function getPlayerLogEvents(
  importId: string,
  playerName: string,
): Promise<LogEventRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('logEvents', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('logEvents')
      .index('byImportPlayer')
      .getAll(
        IDBKeyRange.only([importId, playerName.trim().toLowerCase()]),
      )

    const records = await requestResult<LogEventRecord[]>(request)
    await completed

    return records.sort(
      (a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0),
    )
  } finally {
    database.close()
  }
}

export async function getImportLogEvents(
  importId: string,
): Promise<LogEventRecord[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('logEvents', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('logEvents')
      .index('byImportId')
      .getAll(importId)

    const records = await requestResult<LogEventRecord[]>(request)
    await completed

    return records.sort(
      (a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0),
    )
  } finally {
    database.close()
  }
}

export async function getPlayerPageData(
  importId: string,
  playerKey: string,
): Promise<StoredPlayerPageData[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('pageData', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('pageData')
      .index('byImportPlayer')
      .getAll(IDBKeyRange.only([importId, playerKey]))

    const records = await requestResult<StoredPlayerPageData[]>(request)
    await completed

    return records
  } finally {
    database.close()
  }
}

export async function getImportPageData(
  importId: string,
): Promise<StoredPlayerPageData[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('pageData', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('pageData')
      .index('byImportId')
      .getAll(importId)

    const records = await requestResult<StoredPlayerPageData[]>(request)
    await completed

    return records
  } finally {
    database.close()
  }
}

export async function getImportPageDataByType(
  importId: string,
  pageType: PlayerPageType,
): Promise<StoredPlayerPageData[]> {
  const database = await openDatabase()

  try {
    const transaction = database.transaction('pageData', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('pageData')
      .index('byImportPageType')
      .getAll(IDBKeyRange.only([importId, pageType]))

    const records = await requestResult<StoredPlayerPageData[]>(request)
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

  const maxResults = Math.max(1, Math.floor(limit))
  const database = await openDatabase()

  try {
    const transaction = database.transaction('sourceFiles', 'readonly')
    const completed = transactionDone(transaction)

    const request = transaction
      .objectStore('sourceFiles')
      .index('byImportType')
      .getAll(IDBKeyRange.only([importId, 'logs']))

    const sourceFiles = await requestResult<SourceFileRecord[]>(request)
    await completed

    const matchingRecords: LogEntryRecord[] = []

    for (const sourceFile of sourceFiles.sort(compareLogSources)) {
      const stream = createLogTextStream(
        sourceFile.blob,
        sourceFile.compressed,
      )

      const timeContext = createLogTimeContext(sourceFile)
      const fileMatches: LogEntryRecord[] = []
      let lineNumber = 0

      for await (const rawLine of readLines(stream)) {
        lineNumber += 1
        if (rawLine.trim().length === 0) continue

        const parsed = resolveLogTimestamp(
          parseLogLine(rawLine, sourceFile.name),
          sourceFile,
          timeContext,
        )

        const searchableTokens = new Set(
          tokenize(`${rawLine} ${parsed.message}`),
        )

        if (!tokens.every((token) => searchableTokens.has(token))) {
          continue
        }

        fileMatches.push({
          id: createId(
            importId,
            sourceFile.id,
            String(lineNumber),
          ),
          importId,
          sourceFile: sourceFile.path,
          lineNumber,
          ...parsed,
        })

        if (fileMatches.length > maxResults) {
          fileMatches.shift()
        }
      }

      if (
        timeContext.usesModifiedDate &&
        timeContext.usedFallbackDate &&
        !timeContext.sawExplicitDate &&
        timeContext.rolloverCount > 0
      ) {
        const offsetMs =
          timeContext.rolloverCount * 24 * 60 * 60 * 1000

        for (let index = 0; index < fileMatches.length; index += 1) {
          const record = fileMatches[index]!

          if (record.timestampEstimated && record.timestamp !== null) {
            const timestamp = record.timestamp - offsetMs

            fileMatches[index] = {
              ...record,
              timestamp,
              date: new Date(timestamp).toISOString().slice(0, 10),
            }
          }
        }
      }

      matchingRecords.push(...fileMatches)

      matchingRecords.sort(
        (a, b) =>
          (a.timestamp ?? 0) - (b.timestamp ?? 0) ||
          a.sourceFile.localeCompare(b.sourceFile) ||
          a.lineNumber - b.lineNumber,
      )

      if (matchingRecords.length > maxResults) {
        matchingRecords.length = maxResults
      }
    }

    return matchingRecords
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
      pagePlayerCount: latestImport.pagePlayerCount ?? 0,
      generatedPageCount: latestImport.generatedPageCount ?? 0,
      logEventCount: latestImport.logEventCount ?? 0,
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
