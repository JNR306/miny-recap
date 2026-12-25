export interface DirectoryValidationResult {
  files: File[]
  summary: string
  error?: string
  warning?: string
}

interface DirectoryInspection {
  files: File[]
  error?: string
}

interface StatisticsInspection {
  error?: string
  statisticCount: number
}

interface AdvancementInspection {
  error?: string
  completedCount: number
  recipeEntryCount: number
  completedRecipeCount: number
}

interface PlayerEvent {
  player: string
  playerKey: string
  type: 'join' | 'leave'
  timestamp: number | null
  fileIndex: number
  lineIndex: number
  priority: number
}

interface LogCounters {
  timestampedEntries: number
  nonTimestampedEntries: number
  events: PlayerEvent[]
}

interface SessionAnalysis {
  joins: number
  leaves: number
  matchedSessions: number
  unmatchedJoins: number
  unmatchedLeaves: number
}

interface TimestampContext {
  baseDate: Date | null
  previousTimeOfDay: number | null
  dayOffset: number
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const RESOURCE_LOCATION_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

const LOG_FILENAME_PATTERN =
  /\.(?:log|json|jsonl|ndjson|txt)(?:\.\d+)?(?:\.gz)?$/i

const LOG_LEVEL_PATTERN = /\b(?:TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b/i

const TEXT_TIMESTAMP_PATTERNS = [
  /^\s*\[?\s*\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,9})?/i,
  /^\s*\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/i,
  /^\s*\[\s*\d{1,2}[A-Za-z]{3}\d{4}\s+\d{2}:\d{2}:\d{2}/i,
  /^\s*\d{10,16}\b/,
]

const TIMESTAMP_FIELD_NAMES = new Set([
  'timestamp',
  'time',
  'datetime',
  'date',
  'timemillis',
  'timeunix',
  'epochtime',
  'epochtimestamp',
  'instant',
  'ts',
])

const MESSAGE_FIELD_NAMES = new Set([
  'message',
  'msg',
  'formattedmessage',
  'text',
  'body',
  'log',
])

const LEVEL_FIELD_NAMES = new Set([
  'level',
  'severity',
  'loglevel',
  'priority',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeFieldName(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, '')
}

function getRelativePath(file: File): string {
  return file.webkitRelativePath.replace(/\\/g, '/')
}

function inspectDirectory(
  files: File[],
  expectedFolder: string,
  isRelevantFile: (file: File) => boolean,
): DirectoryInspection {
  if (files.length === 0) {
    return {
      files: [],
      error: 'No files were found in the selected folder.',
    }
  }

  const paths = files.map(getRelativePath)

  if (paths.some((path) => path.length === 0)) {
    return {
      files: [],
      error:
        'The browser could not determine the selected folder structure. Please use a current browser.',
    }
  }

  const segments = paths.map((path) => path.split('/').filter(Boolean))
  const rootNames = new Set(segments.map((parts) => parts[0] ?? ''))

  if (rootNames.size !== 1) {
    return {
      files: [],
      error:
        'The selected files do not belong to one directory. Please select the folder directly.',
    }
  }

  const rootName = [...rootNames][0]

  if (rootName?.toLowerCase() !== expectedFolder) {
    return {
      files: [],
      error: `The selected folder is "${rootName}". Please select the Minecraft "${expectedFolder}" folder directly.`,
    }
  }

  // Only process relevant files directly inside the selected folder.
  // Nested files and unrelated files are deliberately ignored.
  const relevantFiles = files.filter((file) => {
    const parts = getRelativePath(file).split('/').filter(Boolean)

    return (
      parts.length === 2 &&
      parts[0]?.toLowerCase() === expectedFolder &&
      parts[1] === file.name &&
      isRelevantFile(file)
    )
  })

  if (relevantFiles.length === 0) {
    return {
      files: [],
      error: `No expected files were found directly inside "${expectedFolder}/".`,
    }
  }

  return { files: relevantFiles }
}

async function readJsonFile(file: File): Promise<unknown> {
  return JSON.parse(await file.text()) as unknown
}

function inspectStatisticsDocument(data: unknown): StatisticsInspection {
  if (!isRecord(data)) {
    return {
      statisticCount: 0,
      error: 'The JSON root must be an object.',
    }
  }

  if (
    data.DataVersion !== undefined &&
    (!Number.isSafeInteger(data.DataVersion) ||
      (data.DataVersion as number) < 0)
  ) {
    return {
      statisticCount: 0,
      error: '"DataVersion" must be a nonnegative integer when present.',
    }
  }

  if (!isRecord(data.stats)) {
    return {
      statisticCount: 0,
      error: 'The required "stats" object is missing or invalid.',
    }
  }

  let statisticCount = 0

  for (const [category, statistics] of Object.entries(data.stats)) {
    if (!RESOURCE_LOCATION_PATTERN.test(category)) {
      return {
        statisticCount: 0,
        error: `Invalid statistics category "${category}".`,
      }
    }

    if (!isRecord(statistics)) {
      return {
        statisticCount: 0,
        error: `Statistics category "${category}" must be an object.`,
      }
    }

    for (const [statistic, value] of Object.entries(statistics)) {
      if (!RESOURCE_LOCATION_PATTERN.test(statistic)) {
        return {
          statisticCount: 0,
          error: `Invalid statistic identifier "${statistic}".`,
        }
      }

      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return {
          statisticCount: 0,
          error: `Statistic "${statistic}" must have a nonnegative integer value.`,
        }
      }

      statisticCount++
    }
  }

  return { statisticCount }
}

function isValidAdvancementTimestamp(value: unknown): boolean {
  if (value === null) return true

  if (typeof value !== 'string' || value.trim().length === 0) {
    return false
  }

  return (
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{4}$/.test(value) ||
    Number.isFinite(Date.parse(value))
  )
}

function isRecipeUnlock(advancementId: string): boolean {
  const separator = advancementId.indexOf(':')
  if (separator === -1) return false

  const path = advancementId.slice(separator + 1)

  return path === 'recipes' || path.startsWith('recipes/')
}

function inspectAdvancementDocument(data: unknown): AdvancementInspection {
  if (!isRecord(data)) {
    return {
      completedCount: 0,
      recipeEntryCount: 0,
      completedRecipeCount: 0,
      error: 'The JSON root must be an object.',
    }
  }

  if (
    data.DataVersion !== undefined &&
    (!Number.isSafeInteger(data.DataVersion) ||
      (data.DataVersion as number) < 0)
  ) {
    return {
      completedCount: 0,
      recipeEntryCount: 0,
      completedRecipeCount: 0,
      error: '"DataVersion" must be a nonnegative integer when present.',
    }
  }

  let completedCount = 0
  let recipeEntryCount = 0
  let completedRecipeCount = 0

  for (const [advancementId, progress] of Object.entries(data)) {
    if (advancementId === 'DataVersion') continue

    if (!RESOURCE_LOCATION_PATTERN.test(advancementId)) {
      return {
        completedCount: 0,
        recipeEntryCount: 0,
        completedRecipeCount: 0,
        error: `Invalid advancement identifier "${advancementId}".`,
      }
    }

    if (!isRecord(progress)) {
      return {
        completedCount: 0,
        recipeEntryCount: 0,
        completedRecipeCount: 0,
        error: `Progress for "${advancementId}" must be an object.`,
      }
    }

    if (!isRecord(progress.criteria)) {
      return {
        completedCount: 0,
        recipeEntryCount: 0,
        completedRecipeCount: 0,
        error: `The "criteria" object for "${advancementId}" is missing or invalid.`,
      }
    }

    if (typeof progress.done !== 'boolean') {
      return {
        completedCount: 0,
        recipeEntryCount: 0,
        completedRecipeCount: 0,
        error: `The "done" field for "${advancementId}" must be a boolean.`,
      }
    }

    for (const [criterion, timestamp] of Object.entries(progress.criteria)) {
      if (!criterion.trim() || !isValidAdvancementTimestamp(timestamp)) {
        return {
          completedCount: 0,
          recipeEntryCount: 0,
          completedRecipeCount: 0,
          error: `The criteria timestamps for "${advancementId}" are invalid.`,
        }
      }
    }

    if (isRecipeUnlock(advancementId)) {
      recipeEntryCount++

      if (progress.done) {
        completedRecipeCount++
      }
    } else if (progress.done) {
      completedCount++
    }
  }

  return {
    completedCount,
    recipeEntryCount,
    completedRecipeCount,
  }
}

function createSkippedFilesWarning(
  type: string,
  skippedFiles: string[],
): string | undefined {
  if (skippedFiles.length === 0) return undefined

  const firstReason = skippedFiles[0] ?? 'Unknown file'
  const additionalCount = skippedFiles.length - 1
  const additionalText =
    additionalCount > 0 ? ` and ${additionalCount} more` : ''

  return (
    `${skippedFiles.length} ${type} file(s) were skipped. ` +
    `Example: ${firstReason}${additionalText}.`
  )
}

function createFailureDetails(skippedFiles: string[]): string {
  if (skippedFiles.length === 0) return ''

  const examples = skippedFiles.slice(0, 3).join(' | ')
  const remaining = skippedFiles.length - 3
  const additionalText = remaining > 0 ? ` | and ${remaining} more` : ''

  return ` Rejected files: ${examples}${additionalText}.`
}

export async function validateStatisticsDirectory(
  files: File[],
): Promise<DirectoryValidationResult> {
  const directory = inspectDirectory(
    files,
    'stats',
    (file) => file.name.toLowerCase().endsWith('.json'),
  )

  if (directory.error) {
    return {
      files: [],
      summary: '',
      error: directory.error,
    }
  }

  const validFiles: File[] = []
  const skippedFiles: string[] = []
  let totalStatistics = 0

  for (const file of directory.files) {
    const uuid = file.name.slice(0, -'.json'.length)

    if (!UUID_PATTERN.test(uuid)) {
      skippedFiles.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const data = await readJsonFile(file)
      const inspection = inspectStatisticsDocument(data)

      if (inspection.error) {
        skippedFiles.push(`${file.name}: ${inspection.error}`)
        continue
      }

      validFiles.push(file)
      totalStatistics += inspection.statisticCount
    } catch {
      skippedFiles.push(`${file.name}: invalid JSON`)
    }
  }

  if (validFiles.length === 0) {
    return {
      files: [],
      summary: '',
      error:
        'No valid player statistics files were found. Each JSON file must be named with a player UUID and contain a valid "stats" object.' +
        createFailureDetails(skippedFiles),
    }
  }

  const warnings: string[] = []
  const skippedWarning = createSkippedFilesWarning('statistics', skippedFiles)

  if (skippedWarning) warnings.push(skippedWarning)

  if (totalStatistics === 0) {
    warnings.push('The valid files contain no recorded statistic entries.')
  }

  return {
    files: validFiles,
    summary:
      `Validated ${validFiles.length} player statistics file(s) with ` +
      `${totalStatistics.toLocaleString()} recorded statistic entries.`,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  }
}

export async function validateAdvancementsDirectory(
  files: File[],
): Promise<DirectoryValidationResult> {
  const directory = inspectDirectory(
    files,
    'advancements',
    (file) => file.name.toLowerCase().endsWith('.json'),
  )

  if (directory.error) {
    return {
      files: [],
      summary: '',
      error: directory.error,
    }
  }

  const validFiles: File[] = []
  const skippedFiles: string[] = []

  let completedAdvancements = 0
  let recipeEntries = 0
  let completedRecipes = 0

  for (const file of directory.files) {
    const uuid = file.name.slice(0, -'.json'.length)

    if (!UUID_PATTERN.test(uuid)) {
      skippedFiles.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const data = await readJsonFile(file)
      const inspection = inspectAdvancementDocument(data)

      if (inspection.error) {
        skippedFiles.push(`${file.name}: ${inspection.error}`)
        continue
      }

      validFiles.push(file)
      completedAdvancements += inspection.completedCount
      recipeEntries += inspection.recipeEntryCount
      completedRecipes += inspection.completedRecipeCount
    } catch {
      skippedFiles.push(`${file.name}: invalid JSON`)
    }
  }

  if (validFiles.length === 0) {
    return {
      files: [],
      summary: '',
      error:
        'No valid player advancement files were found. Each JSON file must be named with a player UUID and contain valid advancement progress data.' +
        createFailureDetails(skippedFiles),
    }
  }

  const warnings: string[] = []
  const skippedWarning = createSkippedFilesWarning('advancement', skippedFiles)

  if (skippedWarning) warnings.push(skippedWarning)

  if (completedAdvancements === 0 && completedRecipes === 0) {
    warnings.push('No completed advancements or recipe unlocks were found.')
  }

  return {
    files: validFiles,
    summary:
      `Validated ${validFiles.length} player advancement file(s): ` +
      `${completedAdvancements.toLocaleString()} completed advancements, ` +
      `${recipeEntries.toLocaleString()} recipe entries ` +
      `(${completedRecipes.toLocaleString()} unlocked).`,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  }
}

function createTimestampContext(file: File): TimestampContext {
  const archiveMatch = file.name.match(
    /^(\d{4})-(\d{2})-(\d{2})-\d+\.log(?:\.gz)?$/i,
  )

  const year = archiveMatch?.[1]
  const month = archiveMatch?.[2]
  const day = archiveMatch?.[3]

  let baseDate: Date | null = null

  if (year && month && day) {
    baseDate = new Date(Number(year), Number(month) - 1, Number(day))
  } else if (file.lastModified > 0) {
    const modifiedDate = new Date(file.lastModified)

    baseDate = new Date(
      modifiedDate.getFullYear(),
      modifiedDate.getMonth(),
      modifiedDate.getDate(),
    )
  }

  return {
    baseDate,
    previousTimeOfDay: null,
    dayOffset: 0,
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

function parseTimestampString(
  value: string,
  context: TimestampContext,
): number | null {
  const trimmed = value.trim()

  if (/^\d{10,19}$/.test(trimmed)) {
    return parseNumericTimestamp(Number(trimmed))
  }

  const timeOnly = trimmed.match(
    /^(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?$/,
  )

  const hoursText = timeOnly?.[1]
  const minutesText = timeOnly?.[2]
  const secondsText = timeOnly?.[3]
  const fractionText = timeOnly?.[4]

  if (hoursText && minutesText && secondsText) {
    return createTimeOnlyTimestamp(
      Number(hoursText),
      Number(minutesText),
      Number(secondsText),
      fractionText ?? '0',
      context,
    )
  }

  const normalized = trimmed.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const parsed = Date.parse(normalized)

  return Number.isFinite(parsed) ? parsed : null
}

function createTimeOnlyTimestamp(
  hours: number,
  minutes: number,
  seconds: number,
  fraction: string,
  context: TimestampContext,
): number | null {
  if (!context.baseDate) return null

  const timeOfDay = hours * 3_600_000 + minutes * 60_000 + seconds * 1000

  // A large backwards jump normally means the log crossed midnight.
  if (
    context.previousTimeOfDay !== null &&
    context.previousTimeOfDay - timeOfDay > 12 * 60 * 60 * 1000
  ) {
    context.dayOffset++
  }

  context.previousTimeOfDay = timeOfDay

  const milliseconds = Number(`0.${fraction}`) * 1000
  const date = new Date(context.baseDate)

  date.setDate(date.getDate() + context.dayOffset)
  date.setHours(hours, minutes, seconds, Math.floor(milliseconds))

  return date.getTime()
}

function parseTextTimestamp(
  text: string,
  context: TimestampContext,
): number | null {
  const cleaned = text
    .replace(/^\uFEFF/, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')

  const isoMatch = cleaned.match(
    /^\s*\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?)\]?/,
  )

  const isoTimestamp = isoMatch?.[1]

  if (isoTimestamp) {
    return parseTimestampString(isoTimestamp, context)
  }

  const javaDateMatch = cleaned.match(
    /^\s*\[\s*(\d{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(\d{4})\s+(\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?\s*\]/i,
  )

  const dayText = javaDateMatch?.[1]
  const monthText = javaDateMatch?.[2]
  const yearText = javaDateMatch?.[3]
  const hourText = javaDateMatch?.[4]
  const minuteText = javaDateMatch?.[5]
  const secondText = javaDateMatch?.[6]
  const fractionText = javaDateMatch?.[7]

  if (
    dayText &&
    monthText &&
    yearText &&
    hourText &&
    minuteText &&
    secondText
  ) {
    const months = [
      'jan',
      'feb',
      'mar',
      'apr',
      'may',
      'jun',
      'jul',
      'aug',
      'sep',
      'oct',
      'nov',
      'dec',
    ]

    const month = months.indexOf(monthText.toLowerCase())

    if (month !== -1) {
      const milliseconds = Number(`0.${fractionText ?? '0'}`) * 1000

      return new Date(
        Number(yearText),
        month,
        Number(dayText),
        Number(hourText),
        Number(minuteText),
        Number(secondText),
        Math.floor(milliseconds),
      ).getTime()
    }
  }

  const timeMatch = cleaned.match(
    /^\s*\[?\s*(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?\s*\]?/,
  )

  const timeHours = timeMatch?.[1]
  const timeMinutes = timeMatch?.[2]
  const timeSeconds = timeMatch?.[3]
  const timeFraction = timeMatch?.[4]

  if (timeHours && timeMinutes && timeSeconds) {
    return createTimeOnlyTimestamp(
      Number(timeHours),
      Number(timeMinutes),
      Number(timeSeconds),
      timeFraction ?? '0',
      context,
    )
  }

  return null
}

function hasTextTimestamp(text: string): boolean {
  const cleaned = text.replace(/^\uFEFF/, '')

  return TEXT_TIMESTAMP_PATTERNS.some((pattern) => pattern.test(cleaned))
}

function getJsonMessages(record: Record<string, unknown>): string[] {
  const messages: string[] = []

  for (const [key, value] of Object.entries(record)) {
    if (!MESSAGE_FIELD_NAMES.has(normalizeFieldName(key))) continue

    if (typeof value === 'string') {
      messages.push(value)
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') messages.push(item)
      }
    } else if (isRecord(value)) {
      for (const nested of Object.values(value)) {
        if (typeof nested === 'string') messages.push(nested)
      }
    }
  }

  return messages
}

function hasJsonLevel(record: Record<string, unknown>): boolean {
  return Object.keys(record).some((key) =>
    LEVEL_FIELD_NAMES.has(normalizeFieldName(key)),
  )
}

function getJsonTimestamp(
  record: Record<string, unknown>,
  context: TimestampContext,
): number | null {
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = normalizeFieldName(key)

    if (!TIMESTAMP_FIELD_NAMES.has(normalizedKey)) continue

    if (typeof value === 'number') {
      const parsed = parseNumericTimestamp(value)
      if (parsed !== null) return parsed
    }

    if (typeof value === 'string') {
      const parsed = parseTimestampString(value, context)
      if (parsed !== null) return parsed
    }

    if (isRecord(value)) {
      for (const [nestedKey, nestedValue] of Object.entries(value)) {
        const normalizedNestedKey = normalizeFieldName(nestedKey)

        if (
          ['epochsecond', 'epochmillis', 'timemillis', 'seconds', 'millis'].includes(
            normalizedNestedKey,
          ) &&
          typeof nestedValue === 'number'
        ) {
          const parsed = parseNumericTimestamp(
            normalizedNestedKey === 'epochsecond' ||
              normalizedNestedKey === 'seconds'
              ? nestedValue * 1000
              : nestedValue,
          )

          if (parsed !== null) return parsed
        }
      }
    }
  }

  return null
}

function getPlayerEvent(
  message: string,
): Omit<PlayerEvent, 'timestamp' | 'fileIndex' | 'lineIndex'> | null {
  const cleaned = message
    .replace(/^\uFEFF/, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')

  const player = '([A-Za-z0-9_.-]{1,32})'

  const patterns: Array<{
    type: 'join' | 'leave'
    pattern: RegExp
    priority: number
  }> = [
    {
      type: 'join',
      pattern: new RegExp(`\\b${player} joined the game\\b`, 'i'),
      priority: 4,
    },
    {
      type: 'leave',
      pattern: new RegExp(`\\b${player} left the game\\b`, 'i'),
      priority: 4,
    },
    {
      type: 'join',
      pattern: new RegExp(`\\b${player} joined (?:the )?server\\b`, 'i'),
      priority: 3,
    },
    {
      type: 'join',
      pattern: new RegExp(
        `\\[connected player\\]\\s*${player}\\s+\\([^)]*\\)\\s+has connected\\b`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'leave',
      pattern: new RegExp(
        `\\[connected player\\]\\s*${player}\\s+\\([^)]*\\)\\s+has disconnected\\b`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'join',
      pattern: new RegExp(
        `\\[${player}\\]\\s*<->\\s*InitialHandler has connected\\b`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'leave',
      pattern: new RegExp(
        `\\[${player}\\]\\s+(?:disconnected with:|has disconnected)`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'leave',
      pattern: new RegExp(
        `\\b${player}\\s+\\([^)]*\\)\\s+has disconnected\\b`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'leave',
      pattern: new RegExp(
        `\\b${player}\\s+has disconnected(?: from (?:the )?server)?\\b`,
        'i',
      ),
      priority: 2,
    },
    {
      type: 'leave',
      pattern: new RegExp(
        `\\b${player}\\s+disconnected from (?:the )?server\\b`,
        'i',
      ),
      priority: 2,
    },
  ]

  for (const candidate of patterns) {
    const match = cleaned.match(candidate.pattern)
    const playerName = match?.[1]

    if (!playerName) continue

    return {
      player: playerName,
      playerKey: playerName.toLowerCase(),
      type: candidate.type,
      priority: candidate.priority,
    }
  }

  // "lost connection" is intentionally not an event.
  // It can occur without a successful join and is often followed
  // by the canonical "left the game" line.
  return null
}

function createPlayerEvent(
  message: string,
  timestamp: number | null,
  fileIndex: number,
  lineIndex: number,
): PlayerEvent | null {
  const match = getPlayerEvent(message)
  if (!match) return null

  return {
    ...match,
    timestamp,
    fileIndex,
    lineIndex,
  }
}

function inspectTextLine(
  rawLine: string,
  context: TimestampContext,
  counters: LogCounters,
  fileIndex: number,
  lineIndex: number,
) {
  const line = rawLine
    .replace(/^\uFEFF/, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .trimStart()

  if (!line.trim()) return

  const timestampPresent = hasTextTimestamp(line)
  const timestamp = parseTextTimestamp(line, context)
  const event = createPlayerEvent(line, timestamp, fileIndex, lineIndex)
  const hasLevel = LOG_LEVEL_PATTERN.test(line)

  if (timestampPresent) {
    counters.timestampedEntries++
  } else if (hasLevel || event) {
    counters.nonTimestampedEntries++
  } else {
    return
  }

  if (event) counters.events.push(event)
}

function inspectJsonValue(
  value: unknown,
  context: TimestampContext,
  counters: LogCounters,
  fileIndex: number,
  lineIndex: { value: number },
) {
  if (Array.isArray(value)) {
    for (const item of value) {
      inspectJsonValue(item, context, counters, fileIndex, lineIndex)
    }

    return
  }

  if (!isRecord(value)) return

  const messages = getJsonMessages(value)
  const hasLevel = hasJsonLevel(value)

  if (messages.length > 0 || hasLevel) {
    let timestamp = getJsonTimestamp(value, context)

    if (timestamp === null) {
      for (const message of messages) {
        timestamp = parseTextTimestamp(message, context)
        if (timestamp !== null) break
      }
    }

    const timestampPresent =
      timestamp !== null || messages.some(hasTextTimestamp)

    if (timestampPresent) {
      counters.timestampedEntries++
    } else {
      counters.nonTimestampedEntries++
    }

    for (const message of messages) {
      const messageTimestamp = timestamp ?? parseTextTimestamp(message, context)

      const event = createPlayerEvent(
        message,
        messageTimestamp,
        fileIndex,
        lineIndex.value,
      )

      if (event) counters.events.push(event)
    }

    lineIndex.value++
    return
  }

  for (const nestedValue of Object.values(value)) {
    if (isRecord(nestedValue) || Array.isArray(nestedValue)) {
      inspectJsonValue(nestedValue, context, counters, fileIndex, lineIndex)
    }
  }
}

function createLogCounters(): LogCounters {
  return {
    timestampedEntries: 0,
    nonTimestampedEntries: 0,
    events: [],
  }
}

function inspectLogText(text: string, file: File, fileIndex: number): LogCounters {
  const counters = createLogCounters()
  const context = createTimestampContext(file)
  const trimmed = text.trim()

  if (!trimmed) return counters

  // Try a complete JSON document first (object or array).
  try {
    const jsonDocument: unknown = JSON.parse(trimmed)

    inspectJsonValue(jsonDocument, context, counters, fileIndex, { value: 0 })

    if (counters.timestampedEntries + counters.nonTimestampedEntries > 0) {
      return counters
    }
  } catch {
    // Regular text logs and JSON Lines are handled below.
  }

  // Process JSON Lines and normal text logs.
  const lineContext = createTimestampContext(file)
  const lineIndex = { value: 0 }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (!line) {
      lineIndex.value++
      continue
    }

    try {
      const jsonLine: unknown = JSON.parse(line)

      const before =
        counters.timestampedEntries + counters.nonTimestampedEntries

      inspectJsonValue(jsonLine, lineContext, counters, fileIndex, lineIndex)

      const after =
        counters.timestampedEntries + counters.nonTimestampedEntries

      if (after > before) continue
    } catch {
      // Not a JSON record. Continue with normal text parsing.
    }

    inspectTextLine(
      rawLine,
      lineContext,
      counters,
      fileIndex,
      lineIndex.value,
    )

    lineIndex.value++
  }

  return counters
}

function getArchiveOrder(file: File): { date: number; run: number } | null {
  const match = file.name.match(
    /^(\d{4})-(\d{2})-(\d{2})-(\d+)\.log(?:\.gz)?$/i,
  )

  const year = match?.[1]
  const month = match?.[2]
  const day = match?.[3]
  const run = match?.[4]

  if (!year || !month || !day || !run) return null

  return {
    date: new Date(Number(year), Number(month) - 1, Number(day)).getTime(),
    run: Number(run),
  }
}

function compareLogFiles(a: File, b: File): number {
  const archiveA = getArchiveOrder(a)
  const archiveB = getArchiveOrder(b)

  if (archiveA && archiveB) {
    return archiveA.date - archiveB.date || archiveA.run - archiveB.run
  }

  if (archiveA && !archiveB) return -1
  if (!archiveA && archiveB) return 1

  if (a.lastModified > 0 && b.lastModified > 0) {
    return a.lastModified - b.lastModified
  }

  return a.name.localeCompare(b.name)
}

function comparePlayerEvents(a: PlayerEvent, b: PlayerEvent): number {
  if (a.fileIndex === b.fileIndex) {
    return a.lineIndex - b.lineIndex
  }

  if (a.timestamp !== null && b.timestamp !== null && a.timestamp !== b.timestamp) {
    return a.timestamp - b.timestamp
  }

  return a.fileIndex - b.fileIndex || a.lineIndex - b.lineIndex
}

function deduplicatePlayerEvents(events: PlayerEvent[]): PlayerEvent[] {
  const sortedEvents = [...events].sort(comparePlayerEvents)
  const result: PlayerEvent[] = []
  const lastEventByIdentity = new Map<string, number>()

  for (const event of sortedEvents) {
    const identity = `${event.playerKey}:${event.type}`
    const previousIndex = lastEventByIdentity.get(identity)
    const previous =
      previousIndex === undefined ? undefined : result[previousIndex]

    if (
      previous &&
      previousIndex !== undefined &&
      event.timestamp !== null &&
      previous.timestamp !== null &&
      Math.abs(event.timestamp - previous.timestamp) <= 3000
    ) {
      // Prefer the canonical game event over a proxy connection event.
      if (event.priority > previous.priority) {
        result[previousIndex] = event
      }

      continue
    }

    result.push(event)
    lastEventByIdentity.set(identity, result.length - 1)
  }

  return result.sort(comparePlayerEvents)
}

function reconstructSessions(events: PlayerEvent[]): SessionAnalysis {
  const deduplicatedEvents = deduplicatePlayerEvents(events)
  const activePlayers = new Map<string, PlayerEvent>()

  let joins = 0
  let leaves = 0
  let matchedSessions = 0
  let unmatchedJoins = 0
  let unmatchedLeaves = 0

  for (const event of deduplicatedEvents) {
    if (event.type === 'join') {
      joins++

      if (activePlayers.has(event.playerKey)) {
        unmatchedJoins++
      }

      activePlayers.set(event.playerKey, event)
      continue
    }

    leaves++

    if (activePlayers.has(event.playerKey)) {
      matchedSessions++
      activePlayers.delete(event.playerKey)
    } else {
      unmatchedLeaves++
    }
  }

  // Players still active at the end of the selected logs have no
  // matching leave in the available history.
  unmatchedJoins += activePlayers.size

  return {
    joins,
    leaves,
    matchedSessions,
    unmatchedJoins,
    unmatchedLeaves,
  }
}

function pluralize(value: number, singular: string, plural: string): string {
  return `${value.toLocaleString()} ${value === 1 ? singular : plural}`
}

async function inspectLogFile(file: File, fileIndex: number): Promise<LogCounters> {
  const isGzip = file.name.toLowerCase().endsWith('.gz')

  if (isGzip && typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress .gz log files.')
  }

  let stream = file.stream()

  if (isGzip) {
    stream = stream.pipeThrough(new DecompressionStream('gzip'))
  }

  const text = await new Response(stream).text()
  const inspection = inspectLogText(text, file, fileIndex)

  if (
    inspection.timestampedEntries === 0 &&
    inspection.nonTimestampedEntries === 0
  ) {
    throw new Error(
      'No recognisable timestamped or non-timestamped Minecraft log entries were found.',
    )
  }

  return inspection
}

export async function validateLogsDirectory(
  files: File[],
): Promise<DirectoryValidationResult> {
  const directory = inspectDirectory(
    files,
    'logs',
    (file) => LOG_FILENAME_PATTERN.test(file.name),
  )

  if (directory.error) {
    return {
      files: [],
      summary: '',
      error: directory.error,
    }
  }

  const sortedFiles = [...directory.files].sort(compareLogFiles)
  const validFiles: File[] = []
  const skippedFiles: string[] = []
  const allEvents: PlayerEvent[] = []

  let totalTimestampedEntries = 0
  let totalNonTimestampedEntries = 0

  for (let index = 0; index < sortedFiles.length; index++) {
    const file = sortedFiles[index]

    // noUncheckedIndexedAccess: an array index may be undefined.
    if (!file) continue

    try {
      const inspection = await inspectLogFile(file, index)

      validFiles.push(file)
      totalTimestampedEntries += inspection.timestampedEntries
      totalNonTimestampedEntries += inspection.nonTimestampedEntries
      allEvents.push(...inspection.events)
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'could not read the log file'

      skippedFiles.push(`${file.name}: ${reason}`)
    }
  }

  if (validFiles.length === 0) {
    return {
      files: [],
      summary: '',
      error:
        'No readable Minecraft server log files were found. Check that the selected files contain Minecraft server logs and that compressed archives are valid gzip files.' +
        createFailureDetails(skippedFiles),
    }
  }

  const sessions = reconstructSessions(allEvents)
  const warnings: string[] = []

  const skippedWarning = createSkippedFilesWarning('log', skippedFiles)
  if (skippedWarning) warnings.push(skippedWarning)

  if (totalTimestampedEntries === 0) {
    warnings.push(
      'No timestamps could be extracted. Events were ordered by file and line position; accurate session durations cannot be calculated.',
    )
  }

  if (sessions.unmatchedJoins > 0) {
    warnings.push(
      `${pluralize(sessions.unmatchedJoins, 'join has', 'joins have')} no matching leave. Players may still have been online at the end of the selected logs, or matching leave records may be missing.`,
    )
  }

  if (sessions.unmatchedLeaves > 0) {
    warnings.push(
      `${pluralize(sessions.unmatchedLeaves, 'leave has', 'leaves have')} no preceding join in the selected logs. The player may have joined before the available log history began.`,
    )
  }

  const summary =
    `Validated ${validFiles.length} log file(s): ` +
    `${pluralize(totalTimestampedEntries, 'timestamped entry', 'timestamped entries')} and ` +
    `${pluralize(totalNonTimestampedEntries, 'non-timestamped entry', 'non-timestamped entries')}. ` +
    `${pluralize(sessions.joins, 'join', 'joins')}, ` +
    `${pluralize(sessions.leaves, 'leave', 'leaves')}; ` +
    `${pluralize(sessions.matchedSessions, 'matched session', 'matched sessions')}, ` +
    `${pluralize(sessions.unmatchedJoins, 'unmatched join', 'unmatched joins')}, ` +
    `${pluralize(sessions.unmatchedLeaves, 'unmatched leave', 'unmatched leaves')}.`

  return {
    files: validFiles,
    summary,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  }
}
