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
  raw: string
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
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

interface LogTokenRecord {
  id: string
  importId: string
  token: string
  logEntryId: string
}

interface ParsedLogLine {
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  level: string | null
  player: string | null
  eventType: 'join' | 'leave' | null
}

const DATABASE_NAME = 'miny-recap'
const DATABASE_VERSION = 1
const BATCH_SIZE = 500

const STORE_NAMES = [
  'imports',
  'players',
  'statistics',
  'advancements',
  'advancementCriteria',
  'logs',
  'logTokens',
  'sourceFiles',
] as const

type StoreName = (typeof STORE_NAMES)[number]

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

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
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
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

      if (!database.objectStoreNames.contains('logs')) {
        const store = database.createObjectStore('logs', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byTimestamp', 'timestamp')
        store.createIndex('byDate', 'date')
        store.createIndex('byTime', 'time')
        store.createIndex('byLevel', 'level')
        store.createIndex('byPlayer', 'player')
        store.createIndex('byEventType', 'eventType')
        store.createIndex('bySourceFile', 'sourceFile')
        store.createIndex('byImportTimestamp', ['importId', 'timestamp'])
        store.createIndex('byImportDate', ['importId', 'date'])
        store.createIndex('byImportTime', ['importId', 'time'])
        store.createIndex('byImportLevel', ['importId', 'level'])
        store.createIndex('byImportPlayer', ['importId', 'player'])
        store.createIndex('byImportEventType', ['importId', 'eventType'])
      }

      if (!database.objectStoreNames.contains('logTokens')) {
        const store = database.createObjectStore('logTokens', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byImportToken', ['importId', 'token'])
        store.createIndex('byImportLogEntry', ['importId', 'logEntryId'])
      }

      if (!database.objectStoreNames.contains('sourceFiles')) {
        const store = database.createObjectStore('sourceFiles', { keyPath: 'id' })
        store.createIndex('byImportId', 'importId')
        store.createIndex('byType', 'type')
        store.createIndex('byImportType', ['importId', 'type'])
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
    sourceFiles: 0,
  }

  const players = new Map<string, PlayerRecord>()
  let statisticsEntries = 0
  let advancementEntries = 0
  let advancementCriteria = 0
  let logEntries = 0
  let sourceFiles = 0
  let completedFiles = 0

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

    for (const [fileIndex, file] of selection.logs.entries()) {
      report(`Importing server log: ${file.name}`)
      await saveSourceFile(database, importId, 'logs', file)
      sourceFiles += 1

      const sourceFile = getFilePath(file)
      const stream = createLogTextStream(file)
      let lineNumber = 0
      let logBatch: LogEntryRecord[] = []
      let tokenBatch: LogTokenRecord[] = []

      for await (const rawLine of readLines(stream)) {
        lineNumber += 1
        if (rawLine.trim().length === 0) continue

        const parsed = parseLogLine(rawLine, file.name)
        const logId = createId(importId, String(fileIndex), String(lineNumber))
        const tokens = tokenize(`${rawLine} ${parsed.message}`)

        logBatch.push({
          id: logId,
          importId,
          sourceFile,
          lineNumber,
          raw: rawLine,
          ...parsed,
        })

        for (const token of tokens) {
          tokenBatch.push({
            id: createId(importId, token, logId),
            importId,
            token,
            logEntryId: logId,
          })
        }

        logEntries += 1

        if (logBatch.length >= BATCH_SIZE) {
          await writeBatch(database, 'logs', logBatch)
          await writeBatch(database, 'logTokens', tokenBatch)
          logBatch = []
          tokenBatch = []

          if (lineNumber % 5000 === 0) {
            report(`Reading ${file.name}: ${lineNumber.toLocaleString()} lines processed.`)
          }
        }
      }

      await writeBatch(database, 'logs', logBatch)
      await writeBatch(database, 'logTokens', tokenBatch)
      completedFiles += 1
      report(`Imported log file ${completedFiles} of ${totalFiles}.`)
    }

    await writeBatch(database, 'players', [...players.values()])

    const summary: LocalImportSummary = {
      importId,
      playerCount: players.size,
      statisticsEntries,
      advancementEntries,
      advancementCriteria,
      logEntries,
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
    const tokenTransaction = database.transaction('logTokens', 'readonly')
    const tokenTransactionDone = transactionDone(tokenTransaction)
    const tokenIndex = tokenTransaction.objectStore('logTokens').index('byImportToken')
    const tokenRequests = tokens.map((token) =>
      requestResult<LogTokenRecord[]>(
        tokenIndex.getAll(IDBKeyRange.only([importId, token])),
      ),
    )
    const tokenGroups = await Promise.all(tokenRequests)
    await tokenTransactionDone

    const firstGroup = tokenGroups[0] ?? []
    let matchingIds = new Set(firstGroup.map((record) => record.logEntryId))

    for (const group of tokenGroups.slice(1)) {
      const groupIds = new Set(group.map((record) => record.logEntryId))
      matchingIds = new Set([...matchingIds].filter((id) => groupIds.has(id)))
    }

    const ids = [...matchingIds].slice(0, Math.max(1, limit))
    if (ids.length === 0) return []

    const logTransaction = database.transaction('logs', 'readonly')
    const logTransactionDone = transactionDone(logTransaction)
    const logStore = logTransaction.objectStore('logs')
    const logRequests = ids.map((id) => requestResult<LogEntryRecord | undefined>(logStore.get(id)))
    const results = await Promise.all(logRequests)
    await logTransactionDone

    return results
      .filter((record): record is LogEntryRecord => record !== undefined)
      .sort((a, b) => {
        const aTime = a.timestamp ?? 0
        const bTime = b.timestamp ?? 0
        return aTime - bTime || a.lineNumber - b.lineNumber
      })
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

    return (
      imports
        .filter((record) => record.status === 'complete')
        .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
    )
  } finally {
    database.close()
  }
}
