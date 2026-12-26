
import type { ParsedLogLine } from './database-types'

const LEVEL_PATTERN =
  /\[[^\]]*\b(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\s*\]/i

const ZONED_ISO_TIMESTAMP_PATTERN =
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})/i

const LOCAL_ISO_TIMESTAMP_PATTERN =
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?/i

const ARCHIVE_FILENAME_PATTERN =
  /(?:^|\/)(\d{4}-\d{2}-\d{2})-(\d+)\.(?:log|json|jsonl|ndjson|txt)(?:\.\d+)?(?:\.gz)?$/i

const LATEST_FILENAME_PATTERN =
  /(?:^|\/)latest\.(?:log|json|jsonl|ndjson|txt)(?:\.\d+)?(?:\.gz)?$/i

export interface LogSourceMetadata {
  name: string
  lastModified: number
  path: string
}

export interface LogFileAnalysis {
  lineCount: number
  timestampedEntries: number
  nonTimestampedEntries: number
  recognizedEntries: number
}

export interface ParsedLogLineWithSource extends ParsedLogLine {
  raw: string
  lineNumber: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface LogTimeContext {
  fileDate: string | null
}

interface ArchiveFileOrder {
  date: string
  sequence: number
}

export function getLogFilePath(file: File): string {
  const relativePath = (file as File & { webkitRelativePath?: string })
    .webkitRelativePath

  return (relativePath || file.name).replace(/\\/g, '/')
}

export function isLatestLogFile(file: File): boolean {
  return LATEST_FILENAME_PATTERN.test(getLogFilePath(file))
}

function isValidDate(date: string): boolean {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const parsed = new Date(Date.UTC(year, month - 1, day))

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  )
}

/**
 * The date of a time-only Paper log line comes exclusively from its archive
 * filename. File modification dates are deliberately not used.
 */
function getFileDate(file: LogSourceMetadata): string | null {
  const filenameDate = file.name.match(/\d{4}-\d{2}-\d{2}/)?.[0]

  return filenameDate && isValidDate(filenameDate)
    ? filenameDate
    : null
}

function getTimeSeconds(time: string): number | null {
  const match = time.match(/^(\d{1,2}):(\d{2}):(\d{2})$/)
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3])

  if (hours > 23 || minutes > 59 || seconds > 59) return null

  return hours * 3600 + minutes * 60 + seconds
}

function createLogTimeContext(file: LogSourceMetadata): LogTimeContext {
  return {
    fileDate: getFileDate(file),
  }
}

function parseNumericTimestamp(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null

  if (value >= 1e18) return Math.floor(value / 1e6)
  if (value >= 1e15) return Math.floor(value / 1e3)
  if (value >= 1e12) return Math.floor(value)
  if (value >= 1e9) return Math.floor(value * 1000)

  return null
}

function parseTimestampValue(value: unknown): number | null {
  if (typeof value === 'number') {
    return parseNumericTimestamp(value)
  }

  if (typeof value !== 'string') return null

  const trimmed = value.trim()

  if (/^\d{10,19}$/.test(trimmed)) {
    return parseNumericTimestamp(Number(trimmed))
  }

  if (!ZONED_ISO_TIMESTAMP_PATTERN.test(trimmed)) {
    return null
  }

  const normalized = trimmed.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const timestamp = Date.parse(normalized)

  return Number.isFinite(timestamp) ? timestamp : null
}

function parseLocalDateTime(value: unknown): {
  date: string
  time: string
} | null {
  if (typeof value !== 'string') return null

  const match = value.trim().match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}:\d{2})(?:[.,]\d{1,9})?$/,
  )

  const date = match?.[1]
  const rawTime = match?.[2]

  if (!date || !rawTime || !isValidDate(date)) return null

  const parts = rawTime.split(':')
  const time =
    `${parts[0]!.padStart(2, '0')}:${parts[1]}:${parts[2]}`

  if (getTimeSeconds(time) === null) return null

  return { date, time }
}

function parseDateValue(value: unknown): string | null {
  if (typeof value !== 'string') return null

  const date = value.trim().slice(0, 10)

  return isValidDate(date) ? date : null
}

function parseTimeValue(value: unknown): string | null {
  if (typeof value !== 'string') return null

  const match = value
    .trim()
    .match(/^(\d{1,2}:\d{2}:\d{2})(?:[.,]\d{1,9})?$/)

  if (!match?.[1]) return null

  const parts = match[1].split(':')
  const time =
    `${parts[0]!.padStart(2, '0')}:${parts[1]}:${parts[2]}`

  return getTimeSeconds(time) === null ? null : time
}

function parseInstantObject(value: unknown): number | null {
  if (!isRecord(value)) return null

  const epochSecond = value.epochSecond ?? value.seconds
  const nanoOfSecond = value.nanoOfSecond ?? value.nanos

  if (
    typeof epochSecond !== 'number' ||
    !Number.isFinite(epochSecond)
  ) {
    return null
  }

  const nanos =
    typeof nanoOfSecond === 'number' &&
    Number.isFinite(nanoOfSecond)
      ? nanoOfSecond
      : 0

  return epochSecond * 1000 + nanos / 1_000_000
}

function getStructuredMessage(value: unknown): string | null {
  if (typeof value === 'string') return value

  if (Array.isArray(value)) {
    const parts = value
      .map(getStructuredMessage)
      .filter((part): part is string => part !== null)

    return parts.length > 0 ? parts.join('') : null
  }

  if (!isRecord(value)) return null

  for (const key of [
    'formattedMessage',
    'formatted',
    'message',
    'text',
    'content',
    'value',
  ]) {
    const result = getStructuredMessage(value[key])

    if (result !== null) return result
  }

  return null
}

function getStructuredLogMessage(
  structured: Record<string, unknown>,
): string | null {
  for (const key of ['log', 'message', 'msg', 'formattedMessage']) {
    const message = getStructuredMessage(structured[key])

    if (message !== null) return message.trimEnd()
  }

  return null
}

function getStructuredTimestamp(
  structured: Record<string, unknown>,
): {
  timestamp: number | null
  date: string | null
  time: string | null
} {
  // Prefer the explicit ISO timestamp used by the JSON log format.
  for (const key of [
    '@timestamp',
    'timeMillis',
    'timestampMillis',
    'epochMillis',
    'epochSecond',
    'timestamp',
    'time',
    'datetime',
    'date',
  ]) {
    const timestamp = parseTimestampValue(structured[key])

    if (timestamp !== null) {
      return {
        timestamp,
        date: null,
        time: null,
      }
    }
  }

  const instantTimestamp = parseInstantObject(structured.instant)

  if (instantTimestamp !== null) {
    return {
      timestamp: instantTimestamp,
      date: null,
      time: null,
    }
  }

  for (const key of ['time', 'timestamp', 'datetime', 'date']) {
    const localDateTime = parseLocalDateTime(structured[key])

    if (localDateTime) {
      return {
        timestamp: null,
        date: localDateTime.date,
        time: localDateTime.time,
      }
    }
  }

  const date = parseDateValue(structured.date ?? structured.timestamp)
  const time = parseTimeValue(structured.time ?? structured.timestamp)

  return {
    timestamp: null,
    date,
    time,
  }
}

function stripFormatting(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/§[0-9A-FK-OR]/gi, '')
}

function getPlayerEvent(message: string): {
  player: string | null
  eventType: 'join' | 'leave' | null
} {
  const cleaned = stripFormatting(message)

  // Only actual Paper game messages are session boundaries.
  // Login, disconnect, proxy and transport messages are intentionally ignored.
  const joinMatch = cleaned.match(
    /\b([A-Za-z0-9_.-]{1,32}) joined the game\b/i,
  )

  if (joinMatch?.[1]) {
    return {
      player: joinMatch[1],
      eventType: 'join',
    }
  }

  const leaveMatch = cleaned.match(
    /\b([A-Za-z0-9_.-]{1,32}) left the game\b/i,
  )

  if (leaveMatch?.[1]) {
    return {
      player: leaveMatch[1],
      eventType: 'leave',
    }
  }

  return {
    player: null,
    eventType: null,
  }
}

function getForgeTimestamp(message: string): {
  date: string
  time: string
} | null {
  const match = message.match(
    /\[(\d{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(\d{4})\s+(\d{2}:\d{2}:\d{2})(?:[.,]\d{1,9})?/i,
  )

  const day = match?.[1]
  const monthName = match?.[2]
  const year = match?.[3]
  const time = match?.[4]

  if (!day || !monthName || !year || !time) return null

  const months = [
    'jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
  ]

  const month = months.indexOf(monthName.toLowerCase())

  if (month < 0) return null

  const date =
    `${year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`

  if (!isValidDate(date) || getTimeSeconds(time) === null) {
    return null
  }

  return { date, time }
}

function getBukkitTimestamp(message: string): {
  date: string
  time: string
} | null {
  const match = message.match(
    /\[(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s*)?(\d{1,2})\.\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*(\d{4})\s+(\d{1,2}:\d{2}:\d{2})(?:\s+[A-Z]{2,6})?(?:\s+(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL))?\]/i,
  )

  const day = match?.[1]
  const monthName = match?.[2]
  const year = match?.[3]
  const rawTime = match?.[4]

  if (!day || !monthName || !year || !rawTime) return null

  const months = [
    'jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
  ]

  const month = months.indexOf(monthName.toLowerCase())

  if (month < 0) return null

  const date =
    `${year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`

  const time = parseTimeValue(rawTime)

  if (!isValidDate(date) || !time) return null

  return { date, time }
}

export function parseMinecraftLogLine(rawLine: string): ParsedLogLine {
  const raw = stripFormatting(rawLine)
  let message = raw
  let structured: Record<string, unknown> | null = null

  if (raw.trimStart().startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw)

      if (isRecord(parsed)) {
        structured = parsed
        message = getStructuredLogMessage(parsed) ?? raw
      }
    } catch {
      // A malformed JSON-like line is still checked as ordinary text.
    }
  }

  let timestamp: number | null = null
  let date: string | null = null
  let time: string | null = null

  if (structured) {
    const structuredTimestamp = getStructuredTimestamp(structured)

    timestamp = structuredTimestamp.timestamp
    date = structuredTimestamp.date
    time = structuredTimestamp.time
  }

  if (timestamp === null) {
    const zonedTimestamp = raw.match(
      ZONED_ISO_TIMESTAMP_PATTERN,
    )?.[0]

    if (zonedTimestamp) {
      timestamp = parseTimestampValue(zonedTimestamp)
    }
  }

  if (timestamp !== null) {
    const iso = new Date(timestamp).toISOString()

    date = iso.slice(0, 10)
    time = iso.slice(11, 19)
  } else if (date === null || time === null) {
    const localTimestamp = raw.match(
      LOCAL_ISO_TIMESTAMP_PATTERN,
    )?.[0]

    const localDateTime = parseLocalDateTime(localTimestamp)

    if (localDateTime) {
      date ??= localDateTime.date
      time ??= localDateTime.time
    }
  }

  if (timestamp === null && (date === null || time === null)) {
    const forgeTimestamp = getForgeTimestamp(message)

    if (forgeTimestamp) {
      date ??= forgeTimestamp.date
      time ??= forgeTimestamp.time
    }
  }

  if (timestamp === null && (date === null || time === null)) {
    const bukkitTimestamp = getBukkitTimestamp(message)

    if (bukkitTimestamp) {
      date ??= bukkitTimestamp.date
      time ??= bukkitTimestamp.time
    }
  }

  if (timestamp === null && time === null) {
    const timeMatch = message.match(
      /\[(\d{1,2}:\d{2}:\d{2})(?:[.,]\d{1,9})?(?:\s+(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL))?\]/i,
    )

    time = parseTimeValue(timeMatch?.[1])
  }

  const level =
    (typeof structured?.level === 'string'
      ? structured.level
      : null) ??
    message.match(LEVEL_PATTERN)?.[1]?.toUpperCase() ??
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
    timestampPresent:
      timestamp !== null || (date !== null && time !== null),
  }
}

/**
 * JSON timestamps are used directly.
 * Time-only text log entries use the date in their archive filename.
 * No rollover or file-modification-date correction is applied.
 */
function resolveLogTimestamp(
  parsed: ParsedLogLine,
  context: LogTimeContext,
): ParsedLogLine {
  if (parsed.timestamp !== null) {
    const iso = new Date(parsed.timestamp).toISOString()

    return {
      ...parsed,
      date: iso.slice(0, 10),
      time: iso.slice(11, 19),
      timestampEstimated: false,
      timestampPresent: true,
    }
  }

  const date = parsed.date ?? context.fileDate

  if (!date || !parsed.time || !isValidDate(date)) {
    return {
      ...parsed,
      timestamp: null,
      timestampPresent: false,
    }
  }

  const timeSeconds = getTimeSeconds(parsed.time)

  if (timeSeconds === null) {
    return {
      ...parsed,
      timestamp: null,
      timestampPresent: false,
    }
  }

  const [year, month, day] = date.split('-').map(Number)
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
    date,
    timestamp,
    timestampEstimated: true,
    timestampPresent: true,
  }
}

export function processMinecraftLogFile(
  blob: Blob,
  metadata: LogSourceMetadata,
  compressed: boolean,
  onLine: (
    parsed: ParsedLogLineWithSource,
  ) => void | Promise<void>,
): Promise<LogFileAnalysis> {
  return processLogFile(blob, metadata, compressed, onLine)
}

async function processLogFile(
  blob: Blob,
  metadata: LogSourceMetadata,
  compressed: boolean,
  onLine: (
    parsed: ParsedLogLineWithSource,
  ) => void | Promise<void>,
): Promise<LogFileAnalysis> {
  const context = createLogTimeContext(metadata)
  const stream = createLogTextStream(blob, compressed)

  let lineCount = 0
  let sourceLineNumber = 0
  let timestampedEntries = 0
  let nonTimestampedEntries = 0
  let recognizedEntries = 0

  for await (const raw of readLogLines(stream)) {
    sourceLineNumber += 1

    const rawLine = raw.replace(/^\uFEFF/, '')

    if (!rawLine.trim()) continue

    lineCount += 1

    const parsed = resolveLogTimestamp(
      parseMinecraftLogLine(rawLine),
      context,
    )

    if (parsed.timestampPresent) {
      timestampedEntries += 1
      recognizedEntries += 1
    } else if (parsed.level !== null || parsed.eventType !== null) {
      nonTimestampedEntries += 1
      recognizedEntries += 1
    }

    await onLine({
      ...parsed,
      raw: rawLine,
      lineNumber: sourceLineNumber,
    })
  }

  return {
    lineCount,
    timestampedEntries,
    nonTimestampedEntries,
    recognizedEntries,
  }
}

function getArchiveFileOrder(path: string): ArchiveFileOrder | null {
  const match = path.match(ARCHIVE_FILENAME_PATTERN)

  const date = match?.[1]
  const sequence = match?.[2]

  if (!date || !sequence || !isValidDate(date)) return null

  return {
    date,
    sequence: Number(sequence),
  }
}

export function compareLogSources(
  a: LogSourceMetadata,
  b: LogSourceMetadata,
): number {
  const archiveA = getArchiveFileOrder(a.path)
  const archiveB = getArchiveFileOrder(b.path)

  if (archiveA && archiveB) {
    return (
      archiveA.date.localeCompare(archiveB.date) ||
      archiveA.sequence - archiveB.sequence ||
      a.path.localeCompare(b.path)
    )
  }

  if (archiveA) return -1
  if (archiveB) return 1

  // Non-archive files have no reliable chronological position.
  // Do not use lastModified as a substitute for log chronology.
  return a.path.localeCompare(b.path)
}

export function compareLogFiles(a: File, b: File): number {
  return compareLogSources(
    {
      name: a.name,
      lastModified: a.lastModified,
      path: getLogFilePath(a),
    },
    {
      name: b.name,
      lastModified: b.lastModified,
      path: getLogFilePath(b),
    },
  )
}

export function normalizePlayerName(name: string): string {
  return name.trim().toLocaleLowerCase('en-US')
}

export function getLogUuidNamePair(
  message: string,
): { uuid: string; name: string } | null {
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

export function tokenize(value: string): string[] {
  const matches = value.toLowerCase().match(/[\p{L}\p{N}_:.-]+/gu) ?? []

  return [...new Set(matches.filter((token) => token.length > 1))]
}

function createLogTextStream(
  blob: Blob,
  compressed: boolean,
): ReadableStream<string> {
  let byteStream =
    blob.stream() as unknown as ReadableStream<Uint8Array>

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

async function* readLogLines(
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
