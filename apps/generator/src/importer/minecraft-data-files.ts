
export interface ParsedStatisticEntry {
  category: string
  statistic: string
  value: number
}

export interface StatisticsDocumentInspection {
  entries: ParsedStatisticEntry[]
  statisticCount: number
  error?: string
}

export interface ParsedAdvancementEntry {
  advancement: string
  kind: 'advancement' | 'recipe'
  completed: boolean
  criteria: Record<string, unknown>
}

export interface AdvancementDocumentInspection {
  entries: ParsedAdvancementEntry[]
  completedCount: number
  recipeEntryCount: number
  completedRecipeCount: number
  error?: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RESOURCE_LOCATION_PATTERN = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

export function getMinecraftPlayerUuid(fileName: string): string | null {
  const match = fileName.match(
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i,
  )
  return match && UUID_PATTERN.test(match[1]!) ? match[1]!.toLowerCase() : null
}

export function parseMinecraftJsonObject(
  content: string,
  fileName: string,
): Record<string, unknown> {
  let parsed: unknown

  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error(`${fileName}: The selected JSON file could not be parsed.`)
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${fileName}: Expected a JSON object at the file root.`)
  }

  return parsed as Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateDataVersion(data: Record<string, unknown>): string | null {
  if (
    data.DataVersion !== undefined &&
    (!Number.isSafeInteger(data.DataVersion) ||
      (data.DataVersion as number) < 0)
  ) {
    return '"DataVersion" must be a nonnegative integer when present.'
  }

  return null
}

export function inspectStatisticsDocument(
  data: unknown,
): StatisticsDocumentInspection {
  const invalid = (error: string): StatisticsDocumentInspection => ({
    entries: [],
    statisticCount: 0,
    error,
  })

  if (!isRecord(data)) {
    return invalid('The JSON root must be an object.')
  }

  const versionError = validateDataVersion(data)
  if (versionError) return invalid(versionError)

  if (!isRecord(data.stats)) {
    return invalid('The required "stats" object is missing or invalid.')
  }

  const entries: ParsedStatisticEntry[] = []

  for (const [category, statistics] of Object.entries(data.stats)) {
    if (!RESOURCE_LOCATION_PATTERN.test(category)) {
      return invalid(`Invalid statistics category "${category}".`)
    }

    if (!isRecord(statistics)) {
      return invalid(`Statistics category "${category}" must be an object.`)
    }

    for (const [statistic, value] of Object.entries(statistics)) {
      if (!RESOURCE_LOCATION_PATTERN.test(statistic)) {
        return invalid(`Invalid statistic identifier "${statistic}".`)
      }

      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 0
      ) {
        return invalid(
          `Statistic "${statistic}" must have a nonnegative integer value.`,
        )
      }

      entries.push({ category, statistic, value })
    }
  }

  return { entries, statisticCount: entries.length }
}

function isValidDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): boolean {
  if (
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return false
  }

  const leapYear =
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)

  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ]

  return day >= 1 && day <= daysInMonth[month - 1]!
}

function isValidAdvancementTimestamp(value: unknown): boolean {
  if (value === null) return true
  if (typeof value !== 'string' || value.trim().length === 0) return false

  const timestamp = value.trim()

  // Minecraft Java Edition writes criterion dates with SimpleDateFormat:
  // yyyy-MM-dd HH:mm:ss Z (for example: 2026-12-20 12:30:00 +0100).
  // This is not an ECMAScript date-time string, so Date.parse() is not
  // portable across browsers. Parse and validate the fields explicitly.
  const minecraftMatch = timestamp.match(
    /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/,
  )

  if (minecraftMatch) {
    const [
      ,
      year,
      month,
      day,
      hour,
      minute,
      second,
      ,
      offsetHour,
      offsetMinute,
    ] = minecraftMatch

    return (
      isValidDateTime(
        Number(year),
        Number(month),
        Number(day),
        Number(hour),
        Number(minute),
        Number(second),
      ) &&
      Number(offsetHour) <= 23 &&
      Number(offsetMinute) <= 59
    )
  }

  // Also accept explicit ISO-8601 timestamps from compatible exporters.
  const isoMatch = timestamp.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/,
  )

  if (!isoMatch) return false

  const [
    ,
    year,
    month,
    day,
    hour,
    minute,
    second,
    zone,
    offsetHour,
    offsetMinute,
  ] = isoMatch

  return (
    isValidDateTime(
      Number(year),
      Number(month),
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ) &&
    (zone === 'Z' ||
      (Number(offsetHour) <= 23 && Number(offsetMinute) <= 59))
  )
}

function isRecipeUnlock(advancementId: string): boolean {
  const separator = advancementId.indexOf(':')
  if (separator === -1) return false

  const path = advancementId.slice(separator + 1)
  return path === 'recipes' || path.startsWith('recipes/')
}

export function inspectAdvancementDocument(
  data: unknown,
): AdvancementDocumentInspection {
  const invalid = (error: string): AdvancementDocumentInspection => ({
    entries: [],
    completedCount: 0,
    recipeEntryCount: 0,
    completedRecipeCount: 0,
    error,
  })

  if (!isRecord(data)) {
    return invalid('The JSON root must be an object.')
  }

  const versionError = validateDataVersion(data)
  if (versionError) return invalid(versionError)

  const entries: ParsedAdvancementEntry[] = []
  let completedCount = 0
  let recipeEntryCount = 0
  let completedRecipeCount = 0

  for (const [advancement, progressValue] of Object.entries(data)) {
    if (advancement === 'DataVersion') continue

    if (!RESOURCE_LOCATION_PATTERN.test(advancement)) {
      return invalid(`Invalid advancement identifier "${advancement}".`)
    }

    if (!isRecord(progressValue)) {
      return invalid(`Progress for "${advancement}" must be an object.`)
    }

    if (!isRecord(progressValue.criteria)) {
      return invalid(
        `The "criteria" object for "${advancement}" is missing or invalid.`,
      )
    }

    if (typeof progressValue.done !== 'boolean') {
      return invalid(`The "done" field for "${advancement}" must be a boolean.`)
    }

    const criteria = progressValue.criteria

    for (const [criterion, timestamp] of Object.entries(criteria)) {
      if (!criterion.trim() || !isValidAdvancementTimestamp(timestamp)) {
        return invalid(`The criteria timestamps for "${advancement}" are invalid.`)
      }
    }

    const kind = isRecipeUnlock(advancement) ? 'recipe' : 'advancement'
    const completed = progressValue.done

    entries.push({ advancement, kind, completed, criteria })

    if (kind === 'recipe') {
      recipeEntryCount += 1
      if (completed) completedRecipeCount += 1
    } else if (completed) {
      completedCount += 1
    }
  }

  return {
    entries,
    completedCount,
    recipeEntryCount,
    completedRecipeCount,
  }
}
