import type { ParsedLogLine } from './database-types'

export interface LogSourceMetadata {
  name: string
  path: string
  lastModified?: number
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

const ARCHIVE_PATTERN = /^(\d{4}-\d{2}-\d{2})-([1-9]\d*)\.log\.gz$/
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const LEVEL_PATTERN = /\b(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b/i

function validDate(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return false

  const [, year, month, day] = match.map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day!))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day
  )
}

export function getLogFilePath(file: File): string {
  const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath
  return (path || file.name).replace(/\\/g, '/')
}

function archiveFromPath(path: string): { date: string; sequence: number } | null {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length > 2 || (parts.length === 2 && parts[0] !== 'logs')) return null

  const match = parts.at(-1)?.match(ARCHIVE_PATTERN)
  const date = match?.[1]
  const sequence = match?.[2]
  if (!date || !sequence || !validDate(date)) return null

  return { date, sequence: Number(sequence) }
}

export function isSupportedLogArchivePath(path: string): boolean {
  return archiveFromPath(path) !== null
}

export function isSupportedLogArchive(file: File): boolean {
  return isSupportedLogArchivePath(getLogFilePath(file))
}

export function compareLogSources(a: LogSourceMetadata, b: LogSourceMetadata): number {
  const left = archiveFromPath(a.path || a.name)
  const right = archiveFromPath(b.path || b.name)

  if (left && right) {
    return left.date.localeCompare(right.date) || left.sequence - right.sequence
  }
  if (left) return -1
  if (right) return 1
  return (a.path || a.name).localeCompare(b.path || b.name)
}

export function compareLogFiles(a: File, b: File): number {
  return compareLogSources(
    { name: a.name, path: getLogFilePath(a) },
    { name: b.name, path: getLogFilePath(b) },
  )
}

export function normalizePlayerName(name: string): string {
  return name.trim().toLocaleLowerCase('en-US')
}

export function getLogUuidNamePair(message: string): { uuid: string; name: string } | null {
  const patterns = [
    new RegExp(`UUID of player\\s+([A-Za-z0-9_]{1,16})\\s+is\\s+(${UUID_PATTERN})`, 'i'),
    new RegExp(`Floodgate player logged in as\\s+(.+?)\\s+joined\\s+\\(UUID:\\s*(${UUID_PATTERN})\\)`, 'i'),
    new RegExp(`GameProfile[^[]*\\[id=(${UUID_PATTERN}),\\s*name=([^,\\]]+)`, 'i'),
  ]

  for (const [index, pattern] of patterns.entries()) {
    const match = message.match(pattern)
    const first = match?.[1]?.trim()
    const second = match?.[2]?.trim()
    const uuid = index === 2 ? first : second
    const name = index === 2 ? second : first

    if (uuid && name && name.length <= 32) {
      return { uuid: uuid.toLowerCase(), name }
    }
  }

  return null
}

export function tokenize(value: string): string[] {
  const words = value.toLocaleLowerCase('en-US').match(/[\p{L}\p{N}_:.-]+/gu) ?? []
  return [...new Set(words.filter((word) => word.length > 1))]
}

function stripFormatting(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/§[0-9A-FK-OR]/gi, '')
}

function playerEvent(message: string): Pick<ParsedLogLine, 'player' | 'eventType'> {
  const clean = stripFormatting(message)
  const join = clean.match(/(?:^|[\s\]])([A-Za-z0-9_.-]{1,32})(?:\s+\(formerly known as [^)]+\))?\s+joined the game\b/i)
  if (join?.[1]) return { player: join[1], eventType: 'join' }

  const leave = clean.match(/(?:^|[\s\]])([A-Za-z0-9_.-]{1,32})\s+left the game\b/i)
  if (leave?.[1]) return { player: leave[1], eventType: 'leave' }

  return { player: null, eventType: null }
}

function utcTimestamp(date: string, time: string): number | null {
  if (!validDate(date)) return null
  const match = time.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?$/)
  if (!match) return null

  const [, hour, minute, second, fraction = ''] = match
  const h = Number(hour)
  const m = Number(minute)
  const s = Number(second)
  if (h > 23 || m > 59 || s > 59) return null

  const milliseconds = Number(fraction.slice(0, 3).padEnd(3, '0') || 0)
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year!, month! - 1, day!, h, m, s, milliseconds)
}

function dateAndTime(timestamp: number): { date: string; time: string } {
  const iso = new Date(timestamp).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 23).replace(/\.000$/, '') }
}

function parseNumericTimestamp(value: number): number | null {
  if (!Number.isFinite(value)) return null
  const magnitude = Math.abs(value)
  if (magnitude >= 1e18) return Math.floor(value / 1e6)
  if (magnitude >= 1e15) return Math.floor(value / 1e3)
  if (magnitude >= 1e12) return Math.floor(value)
  if (magnitude >= 1e9) return Math.floor(value * 1000)
  return null
}

function parseTimestamp(value: unknown): { timestamp: number; estimated: boolean } | null {
  if (typeof value === 'number') {
    const timestamp = parseNumericTimestamp(value)
    return timestamp === null ? null : { timestamp, estimated: false }
  }
  if (typeof value !== 'string') return null

  const text = value.trim()
  if (/^\d{10,19}$/.test(text)) {
    const timestamp = parseNumericTimestamp(Number(text))
    return timestamp === null ? null : { timestamp, estimated: false }
  }

  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)
  if (zoned) {
    const timestamp = Date.parse(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
    return Number.isFinite(timestamp) ? { timestamp, estimated: false } : null
  }

  const local = text.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,9})?)$/)
  if (local?.[1] && local[2]) {
    const timestamp = utcTimestamp(local[1], local[2])
    return timestamp === null ? null : { timestamp, estimated: true }
  }

  return null
}

function nestedMessage(value: unknown): string | null {
  if (typeof value === 'string') return value.trimEnd()
  if (Array.isArray(value)) return value.map(nestedMessage).filter(Boolean).join('') || null
  if (!value || typeof value !== 'object') return null

  const record = value as Record<string, unknown>
  for (const key of ['formattedMessage', 'message', 'text', 'content', 'value']) {
    const message = nestedMessage(record[key])
    if (message !== null) return message
  }
  return null
}

function parseStructuredLine(raw: string): {
  message: string
  level: string | null
  timestamp: number | null
  date: string | null
  time: string | null
  estimated: boolean
} | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  const record = value as Record<string, unknown>
  const message = nestedMessage(record.message) ?? nestedMessage(record.log) ?? nestedMessage(record.msg) ?? raw
  let parsedTime: { timestamp: number; estimated: boolean } | null = null

  for (const key of ['@timestamp', 'timeMillis', 'timestampMillis', 'epochMillis', 'epochSecond', 'timestamp', 'time', 'datetime', 'date']) {
    parsedTime = parseTimestamp(record[key])
    if (parsedTime) break
  }

  if (!parsedTime && record.instant && typeof record.instant === 'object') {
    const instant = record.instant as Record<string, unknown>
    const seconds = instant.epochSecond ?? instant.seconds
    const nanos = instant.nanoOfSecond ?? instant.nanos ?? 0
    if (typeof seconds === 'number' && typeof nanos === 'number') {
      parsedTime = { timestamp: seconds * 1000 + nanos / 1e6, estimated: false }
    }
  }

  const dateTime = parsedTime ? dateAndTime(parsedTime.timestamp) : null
  const rawLevel = record.level ?? record['log.level']

  return {
    message,
    level: typeof rawLevel === 'string' ? rawLevel.toUpperCase() : null,
    timestamp: parsedTime?.timestamp ?? null,
    date: dateTime?.date ?? null,
    time: dateTime?.time ?? null,
    estimated: parsedTime?.estimated ?? false,
  }
}

function parseTextTime(raw: string): {
  timestamp: number | null
  date: string | null
  time: string | null
  estimated: boolean
} {
  const zonedMatch = raw.match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})/i)
  if (zonedMatch?.[0]) {
    const parsed = parseTimestamp(zonedMatch[0])
    if (parsed) {
      const parts = dateAndTime(parsed.timestamp)
      return { ...parts, timestamp: parsed.timestamp, estimated: false }
    }
  }

  const isoMatch = raw.match(/(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,9})?)/)
  if (isoMatch?.[1] && isoMatch[2]) {
    const timestamp = utcTimestamp(isoMatch[1], isoMatch[2])
    if (timestamp !== null) {
      return { date: isoMatch[1], time: isoMatch[2], timestamp, estimated: true }
    }
  }

  const forge = raw.match(/\[(\d{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(\d{4})\s+(\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?)/i)
  if (forge?.[1] && forge[2] && forge[3] && forge[4]) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const month = months.indexOf(forge[2].toLowerCase()) + 1
    const date = `${forge[3]}-${String(month).padStart(2, '0')}-${forge[1].padStart(2, '0')}`
    const timestamp = utcTimestamp(date, forge[4])
    if (timestamp !== null) return { date, time: forge[4], timestamp, estimated: true }
  }

  const bukkit = raw.match(/\[(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s*(\d{1,2})\.\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*(\d{4})\s+(\d{1,2}:\d{2}:\d{2})/i)
  if (bukkit?.[1] && bukkit[2] && bukkit[3] && bukkit[4]) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const month = months.indexOf(bukkit[2].toLowerCase()) + 1
    const date = `${bukkit[3]}-${String(month).padStart(2, '0')}-${bukkit[1].padStart(2, '0')}`
    const timestamp = utcTimestamp(date, bukkit[4])
    if (timestamp !== null) return { date, time: bukkit[4], timestamp, estimated: true }
  }

  const timeMatch = raw.match(/\[(\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,9})?)(?:\s+(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL))?\]/i)
  return {
    timestamp: null,
    date: null,
    time: timeMatch?.[1] ?? null,
    estimated: true,
  }
}

export function parseMinecraftLogLine(rawLine: string): ParsedLogLine {
  const raw = stripFormatting(rawLine)
  const structured = raw.trimStart().startsWith('{') ? parseStructuredLine(raw) : null
  const message = structured?.message ?? raw
  const parsedTime = structured
    ? structured
    : parseTextTime(raw)
  const event = playerEvent(message)
  const timestamp = parsedTime.timestamp
  const date = parsedTime.date
  const time = parsedTime.time
  const level = structured?.level ?? message.match(LEVEL_PATTERN)?.[1]?.toUpperCase() ?? null

  return {
    message,
    date,
    time,
    timestamp,
    timestampEstimated: parsedTime.estimated,
    timestampPresent: timestamp !== null || (date !== null && time !== null),
    level,
    ...event,
  }
}

function resolveTimestamp(parsed: ParsedLogLine, archiveDate: string | null): ParsedLogLine {
  if (parsed.timestamp !== null) return parsed
  const date = parsed.date ?? archiveDate
  if (!date || !parsed.time) {
    return { ...parsed, timestampEstimated: false, timestampPresent: false }
  }

  const timestamp = utcTimestamp(date, parsed.time)
  return timestamp === null
    ? { ...parsed, timestampPresent: false }
    : { ...parsed, date, timestamp, timestampEstimated: true, timestampPresent: true }
}

async function* readLines(blob: Blob, compressed: boolean): AsyncGenerator<string> {
  let stream = blob.stream()
  if (compressed) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot decompress .gz log files.')
    }
    stream = stream.pipeThrough(new DecompressionStream('gzip'))
  }

  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let remainder = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      remainder += decoder.decode(value, { stream: !done })
      let newline = remainder.indexOf('\n')
      while (newline !== -1) {
        yield remainder.slice(0, newline).replace(/\r$/, '')
        remainder = remainder.slice(newline + 1)
        newline = remainder.indexOf('\n')
      }
      if (done) break
    }
    if (remainder) yield remainder.replace(/\r$/, '')
  } finally {
    reader.releaseLock()
  }
}

export async function processMinecraftLogFile(
  blob: Blob,
  metadata: LogSourceMetadata,
  compressed: boolean,
  onLine: (line: ParsedLogLineWithSource) => void | Promise<void>,
): Promise<LogFileAnalysis> {
  const archiveDate = metadata.name.match(/^(\d{4}-\d{2}-\d{2})-\d+\.log(?:\.gz)?$/)?.[1] ?? null
  let lineCount = 0
  let timestampedEntries = 0
  let nonTimestampedEntries = 0
  let recognizedEntries = 0

  for await (const raw of readLines(blob, compressed)) {
    if (!raw.trim()) continue
    lineCount += 1

    const parsed = resolveTimestamp(parseMinecraftLogLine(raw), archiveDate)
    if (parsed.timestampPresent) timestampedEntries += 1
    else if (parsed.level || parsed.eventType) nonTimestampedEntries += 1

    if (parsed.timestampPresent || parsed.level || parsed.eventType) recognizedEntries += 1
    await onLine({ ...parsed, raw, lineNumber: lineCount })
  }

  return { lineCount, timestampedEntries, nonTimestampedEntries, recognizedEntries }
}
