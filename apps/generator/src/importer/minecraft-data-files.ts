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

const UUID_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i
const RESOURCE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

export function getMinecraftPlayerUuid(fileName: string): string | null {
  const match = fileName.match(UUID_FILE)
  return match?.[1]?.toLowerCase() ?? null
}

export function parseMinecraftJsonObject(content: string, fileName: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(content)
  } catch {
    throw new Error(`${fileName}: The selected JSON file could not be parsed.`)
  }
  if (!isRecord(value)) throw new Error(`${fileName}: Expected a JSON object at the file root.`)
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function dataVersionError(data: Record<string, unknown>): string | undefined {
  const value = data.DataVersion
  return value === undefined || (Number.isSafeInteger(value) && (value as number) >= 0)
    ? undefined
    : '"DataVersion" must be a nonnegative integer when present.'
}

function validDateTime(year: number, month: number, day: number, hour: number, minute: number, second: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day >= 1 && day <= days[month - 1]!
}

function validOffset(hour: string, minute: string): boolean {
  return Number(hour) <= 23 && Number(minute) <= 59
}

function validCriterionTimestamp(value: unknown): boolean {
  if (value === null) return true
  if (typeof value !== 'string' || value.trim() === '') return false

  const timestamp = value.trim()
  const minecraft = timestamp.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/)
  if (minecraft) {
    return validDateTime(
      Number(minecraft[1]), Number(minecraft[2]), Number(minecraft[3]),
      Number(minecraft[4]), Number(minecraft[5]), Number(minecraft[6]),
    ) && validOffset(minecraft[8]!, minecraft[9]!)
  }

  const iso = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/)
  if (!iso) return false
  return validDateTime(
    Number(iso[1]), Number(iso[2]), Number(iso[3]),
    Number(iso[4]), Number(iso[5]), Number(iso[6]),
  ) && (iso[7] === 'Z' || validOffset(iso[8]!, iso[9]!))
}

export function inspectStatisticsDocument(data: unknown): StatisticsDocumentInspection {
  const invalid = (error: string): StatisticsDocumentInspection => ({ entries: [], statisticCount: 0, error })
  if (!isRecord(data)) return invalid('The JSON root must be an object.')
  const versionError = dataVersionError(data)
  if (versionError) return invalid(versionError)
  if (!isRecord(data.stats)) return invalid('The required "stats" object is missing or invalid.')

  const entries: ParsedStatisticEntry[] = []
  for (const [category, stats] of Object.entries(data.stats)) {
    if (!RESOURCE.test(category)) return invalid(`Invalid statistics category "${category}".`)
    if (!isRecord(stats)) return invalid(`Statistics category "${category}" must be an object.`)
    for (const [statistic, value] of Object.entries(stats)) {
      if (!RESOURCE.test(statistic)) return invalid(`Invalid statistic identifier "${statistic}".`)
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return invalid(`Statistic "${statistic}" must have a nonnegative integer value.`)
      }
      entries.push({ category, statistic, value })
    }
  }
  return { entries, statisticCount: entries.length }
}

function isRecipe(advancement: string): boolean {
  const path = advancement.slice(advancement.indexOf(':') + 1)
  return path === 'recipes' || path.startsWith('recipes/')
}

export function inspectAdvancementDocument(data: unknown): AdvancementDocumentInspection {
  const invalid = (error: string): AdvancementDocumentInspection => ({
    entries: [], completedCount: 0, recipeEntryCount: 0, completedRecipeCount: 0, error,
  })
  if (!isRecord(data)) return invalid('The JSON root must be an object.')
  const versionError = dataVersionError(data)
  if (versionError) return invalid(versionError)

  const entries: ParsedAdvancementEntry[] = []
  let completedCount = 0
  let recipeEntryCount = 0
  let completedRecipeCount = 0

  for (const [advancement, progress] of Object.entries(data)) {
    if (advancement === 'DataVersion') continue
    if (!RESOURCE.test(advancement)) return invalid(`Invalid advancement identifier "${advancement}".`)
    if (!isRecord(progress)) return invalid(`Progress for "${advancement}" must be an object.`)
    if (!isRecord(progress.criteria)) return invalid(`The "criteria" object for "${advancement}" is missing or invalid.`)
    if (typeof progress.done !== 'boolean') return invalid(`The "done" field for "${advancement}" must be a boolean.`)

    for (const [criterion, timestamp] of Object.entries(progress.criteria)) {
      if (!criterion.trim() || !validCriterionTimestamp(timestamp)) {
        return invalid(`The criteria timestamps for "${advancement}" are invalid.`)
      }
    }

    const recipe = isRecipe(advancement)
    entries.push({ advancement, kind: recipe ? 'recipe' : 'advancement', completed: progress.done, criteria: progress.criteria })
    if (recipe) {
      recipeEntryCount += 1
      if (progress.done) completedRecipeCount += 1
    } else if (progress.done) {
      completedCount += 1
    }
  }

  return { entries, completedCount, recipeEntryCount, completedRecipeCount }
}
