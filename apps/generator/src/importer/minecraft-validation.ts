import {
  compareLogFiles,
  getLogFilePath,
  isSupportedLogArchive,
  processMinecraftLogFile,
} from './minecraft-log-parser'
import {
  reconstructPlayerSessions,
  type SessionEventInput,
} from './session-reconstruction'
import {
  getMinecraftPlayerUuid,
  inspectAdvancementDocument,
  inspectStatisticsDocument,
  parseMinecraftJsonObject,
} from './minecraft-data-files'

export interface DirectoryValidationResult {
  files: File[]
  summary: string
  error?: string
  warning?: string
}

function pathOf(file: File): string {
  const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath
  return (relativePath || file.name).replace(/\\/g, '/')
}

function filesInFolder(files: File[], folder: string, extension: string): File[] {
  if (files.length === 0) throw new Error('No files were found in the selected folder.')

  const paths = files.map(pathOf)
  const roots = new Set(paths.map((path) => path.split('/')[0]?.toLowerCase()))
  if (roots.size !== 1 || !roots.has(folder)) {
    throw new Error(`Please select the Minecraft "${folder}" folder directly.`)
  }

  return files.filter((file) => {
    const parts = pathOf(file).split('/')
    return parts.length === 2 && parts[0]?.toLowerCase() === folder &&
      parts[1] === file.name && file.name.toLowerCase().endsWith(extension)
  })
}

function skippedWarning(type: string, skipped: string[]): string | undefined {
  if (skipped.length === 0) return undefined
  const rest = skipped.length > 1 ? ` and ${skipped.length - 1} more` : ''
  return `${skipped.length} ${type} file(s) were skipped. Example: ${skipped[0]}${rest}.`
}

function fileReadError(file: File, error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  const withoutFileName = message.startsWith(`${file.name}: `)
    ? message.slice(file.name.length + 2)
    : message

  return withoutFileName.includes('could not be parsed')
    ? 'invalid JSON'
    : withoutFileName || 'invalid JSON'
}

function failureDetails(skipped: string[]): string {
  if (skipped.length === 0) return ''
  const examples = skipped.slice(0, 3).join(' | ')
  const rest = skipped.length > 3 ? ` | and ${skipped.length - 3} more` : ''
  return ` Rejected files: ${examples}${rest}.`
}

function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${value.toLocaleString()} ${value === 1 ? singular : plural}`
}

function result(files: File[], summary: string, warning?: string): DirectoryValidationResult {
  return { files, summary, warning }
}

async function readJson(file: File): Promise<Record<string, unknown>> {
  return parseMinecraftJsonObject(await file.text(), file.name)
}

export async function validateStatisticsDirectory(files: File[]): Promise<DirectoryValidationResult> {
  let candidates: File[]
  try {
    candidates = filesInFolder(files, 'stats', '.json')
  } catch (error) {
    return { files: [], summary: '', error: (error as Error).message }
  }

  const valid: File[] = []
  const skipped: string[] = []
  let entries = 0

  for (const file of candidates) {
    if (!getMinecraftPlayerUuid(file.name)) {
      skipped.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const inspection = inspectStatisticsDocument(await readJson(file))
      if (inspection.error) skipped.push(`${file.name}: ${inspection.error}`)
      else {
        valid.push(file)
        entries += inspection.statisticCount
      }
    } catch (error) {
      skipped.push(`${file.name}: ${fileReadError(file, error)}`)
    }
  }

  if (valid.length === 0) {
    return {
      files: [],
      summary: '',
      error: 'No valid player statistics files were found. Each JSON file must be named with a player UUID and contain a valid "stats" object.' + failureDetails(skipped),
    }
  }

  const warnings = [skippedWarning('statistics', skipped)]
  if (entries === 0) warnings.push('The valid files contain no recorded statistic entries.')
  return result(valid,
    `Validated ${valid.length} player statistics file(s) with ${count(entries, 'recorded statistic entry', 'recorded statistic entries')}.`,
    warnings.filter(Boolean).join(' ') || undefined,
  )
}

export async function validateAdvancementsDirectory(files: File[]): Promise<DirectoryValidationResult> {
  let candidates: File[]
  try {
    candidates = filesInFolder(files, 'advancements', '.json')
  } catch (error) {
    return { files: [], summary: '', error: (error as Error).message }
  }

  const valid: File[] = []
  const skipped: string[] = []
  let completed = 0
  let recipes = 0
  let unlockedRecipes = 0

  for (const file of candidates) {
    if (!getMinecraftPlayerUuid(file.name)) {
      skipped.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const inspection = inspectAdvancementDocument(await readJson(file))
      if (inspection.error) skipped.push(`${file.name}: ${inspection.error}`)
      else {
        valid.push(file)
        completed += inspection.completedCount
        recipes += inspection.recipeEntryCount
        unlockedRecipes += inspection.completedRecipeCount
      }
    } catch (error) {
      skipped.push(`${file.name}: ${fileReadError(file, error)}`)
    }
  }

  if (valid.length === 0) {
    return {
      files: [],
      summary: '',
      error: 'No valid player advancement files were found. Each JSON file must be named with a player UUID and contain valid advancement progress data.' + failureDetails(skipped),
    }
  }

  const warnings = [skippedWarning('advancement', skipped)]
  if (completed === 0 && unlockedRecipes === 0) {
    warnings.push('No completed advancements or recipe unlocks were found.')
  }

  return result(valid,
    `Validated ${valid.length} player advancement file(s): ${completed.toLocaleString()} completed advancements, ${recipes.toLocaleString()} recipe entries (${unlockedRecipes.toLocaleString()} unlocked).`,
    warnings.filter(Boolean).join(' ') || undefined,
  )
}

export async function validateLogsDirectory(files: File[]): Promise<DirectoryValidationResult> {
  let archives: File[]
  try {
    if (files.length === 0) throw new Error('No files were found in the selected folder.')
    const paths = files.map(pathOf)
    const roots = new Set(paths.map((path) => path.split('/')[0]?.toLowerCase()))
    if (roots.size !== 1 || !roots.has('logs')) {
      throw new Error('Please select the Minecraft "logs" folder directly.')
    }
    archives = files.filter((file) => {
      const parts = pathOf(file).split('/')
      return parts.length === 2 && parts[0]?.toLowerCase() === 'logs' && isSupportedLogArchive(file)
    }).sort(compareLogFiles)
    if (archives.length === 0) {
      throw new Error(
        'No supported log archives were found. Filenames must use the format YYYY-MM-DD-N.log.gz and be directly inside "logs/".',
      )
    }
  } catch (error) {
    return { files: [], summary: '', error: (error as Error).message }
  }

  const valid: File[] = []
  const skipped: string[] = []
  const events: SessionEventInput[] = []
  let timestamped = 0
  let withoutTimestamp = 0
  let order = 0

  for (const file of archives) {
    const sourceFile = getLogFilePath(file)
    const fileEvents: SessionEventInput[] = []
    try {
      const analysis = await processMinecraftLogFile(
        file,
        { name: file.name, path: sourceFile },
        true,
        (line) => {
          if (line.player && line.eventType) {
            fileEvents.push({
              id: JSON.stringify([sourceFile, line.lineNumber]),
              player: line.player,
              eventType: line.eventType,
              timestamp: line.timestamp,
              timestampEstimated: line.timestampEstimated,
              order: order++,
              message: line.message,
              sourceFile,
              lineNumber: line.lineNumber,
            })
          }
        },
      )
      if (analysis.recognizedEntries === 0) throw new Error('No Minecraft log entries were recognized.')
      timestamped += analysis.timestampedEntries
      withoutTimestamp += analysis.nonTimestampedEntries
      events.push(...fileEvents)
      valid.push(file)
    } catch (error) {
      skipped.push(`${file.name}: ${(error as Error).message || 'could not read the archive'}`)
    }
  }

  if (valid.length === 0) {
    return {
      files: [],
      summary: '',
      error: 'No readable Minecraft server log archives were found. Check that the selected files are valid gzip archives.' + failureDetails(skipped),
    }
  }

  const sessions = reconstructPlayerSessions('validation', events)
  const warnings = [skippedWarning('log', skipped)]
  if (timestamped === 0) {
    warnings.push('No timestamps could be extracted. Events are ordered by archive filename and line position; session durations are unavailable.')
  }
  if (sessions.unmatchedJoins > 0) warnings.push(`${count(sessions.unmatchedJoins, 'join')} had no matching leave in the selected archives.`)
  if (sessions.unmatchedLeaves > 0) warnings.push(`${count(sessions.unmatchedLeaves, 'leave')} had no preceding join in the selected archives.`)
  if (sessions.invalidDurationSessions > 0) warnings.push(`${count(sessions.invalidDurationSessions, 'session')} had timestamps in reverse order; durations are unavailable.`)

  const summary = `Validated ${count(valid.length, 'log archive')}: ` +
    `${count(timestamped, 'timestamped entry', 'timestamped entries')} and ` +
    `${count(withoutTimestamp, 'non-timestamped entry', 'non-timestamped entries')}. ` +
    `${count(sessions.joins, 'join')}, ${count(sessions.leaves, 'leave')}; ` +
    `${count(sessions.matchedSessions, 'matched session')}, ` +
    `${count(sessions.unmatchedJoins, 'unmatched join')}, ` +
    `${count(sessions.unmatchedLeaves, 'unmatched leave')}.`

  return result(valid, summary, warnings.filter(Boolean).join(' ') || undefined)
}
