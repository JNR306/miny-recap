
import {
  compareLogFiles,
  getLogFilePath,
  isLatestLogFile,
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

interface DirectoryInspection {
  files: File[]
  error?: string
}

const LOG_FILENAME_PATTERN =
  /\.(?:log|json|jsonl|ndjson|txt)(?:\.\d+)?(?:\.gz)?$/i

function getRelativePath(file: File): string {
  const path = (file as File & { webkitRelativePath?: string })
    .webkitRelativePath

  return (path || file.name).replace(/\\/g, '/')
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
        'The browser could not determine the selected folder structure. ' +
        'Please use a current browser.',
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

  const rootName = [...rootNames][0] ?? ''

  if (rootName.toLowerCase() !== expectedFolder) {
    return {
      files: [],
      error:
        `The selected folder is "${rootName}". ` +
        `Please select the Minecraft "${expectedFolder}" folder directly.`,
    }
  }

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
      error:
        `No expected files were found directly inside "${expectedFolder}/".`,
    }
  }

  return { files: relevantFiles }
}

async function readJsonFile(
  file: File,
): Promise<Record<string, unknown>> {
  return parseMinecraftJsonObject(await file.text(), file.name)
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
  const additionalText =
    remaining > 0 ? ` | and ${remaining} more` : ''

  return ` Rejected files: ${examples}${additionalText}.`
}

function createValidationResult(
  validFiles: File[],
  summary: string,
  warnings: string[],
): DirectoryValidationResult {
  return {
    files: validFiles,
    summary,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  }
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
    if (!getMinecraftPlayerUuid(file.name)) {
      skippedFiles.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const inspection = inspectStatisticsDocument(
        await readJsonFile(file),
      )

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
        'No valid player statistics files were found. Each JSON file must be ' +
        'named with a player UUID and contain a valid "stats" object.' +
        createFailureDetails(skippedFiles),
    }
  }

  const warnings: string[] = []
  const skippedWarning = createSkippedFilesWarning(
    'statistics',
    skippedFiles,
  )

  if (skippedWarning) warnings.push(skippedWarning)

  if (totalStatistics === 0) {
    warnings.push(
      'The valid files contain no recorded statistic entries.',
    )
  }

  return createValidationResult(
    validFiles,
    `Validated ${validFiles.length} player statistics file(s) with ` +
      `${totalStatistics.toLocaleString()} recorded statistic entries.`,
    warnings,
  )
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
    if (!getMinecraftPlayerUuid(file.name)) {
      skippedFiles.push(`${file.name}: filename is not a UUID`)
      continue
    }

    try {
      const inspection = inspectAdvancementDocument(
        await readJsonFile(file),
      )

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
        'No valid player advancement files were found. Each JSON file must be ' +
        'named with a player UUID and contain valid advancement progress data.' +
        createFailureDetails(skippedFiles),
    }
  }

  const warnings: string[] = []
  const skippedWarning = createSkippedFilesWarning(
    'advancement',
    skippedFiles,
  )

  if (skippedWarning) warnings.push(skippedWarning)

  if (completedAdvancements === 0 && completedRecipes === 0) {
    warnings.push(
      'No completed advancements or recipe unlocks were found.',
    )
  }

  return createValidationResult(
    validFiles,
    `Validated ${validFiles.length} player advancement file(s): ` +
      `${completedAdvancements.toLocaleString()} completed advancements, ` +
      `${recipeEntries.toLocaleString()} recipe entries ` +
      `(${completedRecipes.toLocaleString()} unlocked).`,
    warnings,
  )
}

function pluralize(
  value: number,
  singular: string,
  plural: string,
): string {
  return `${value.toLocaleString()} ${value === 1 ? singular : plural}`
}

export async function validateLogsDirectory(
  files: File[],
): Promise<DirectoryValidationResult> {
  const directory = inspectDirectory(
    files,
    'logs',
    (file) =>
      LOG_FILENAME_PATTERN.test(file.name) &&
      !isLatestLogFile(file),
  )

  if (directory.error) {
    return {
      files: [],
      summary: '',
      error: directory.error,
    }
  }

  // Archive order is YYYY-MM-DD first, then the numeric file suffix.
  // latest.log and equivalent latest files have already been excluded.
  const sortedFiles = [...directory.files].sort(compareLogFiles)

  const validFiles: File[] = []
  const skippedFiles: string[] = []
  const allEvents: SessionEventInput[] = []

  let totalTimestampedEntries = 0
  let totalNonTimestampedEntries = 0
  let nextEventOrder = 0

  for (const [fileIndex, file] of sortedFiles.entries()) {
    const fileEvents: SessionEventInput[] = []
    const sourceFile = getLogFilePath(file)

    try {
      const analysis = await processMinecraftLogFile(
        file,
        {
          name: file.name,
          lastModified: file.lastModified,
          path: sourceFile,
        },
        file.name.toLowerCase().endsWith('.gz'),
        (line) => {
          if (line.player && line.eventType) {
            fileEvents.push({
              id: JSON.stringify([
                'validation',
                fileIndex,
                line.lineNumber,
              ]),
              player: line.player,
              eventType: line.eventType,
              timestamp: line.timestamp,
              timestampEstimated: line.timestampEstimated,
              order: nextEventOrder,
              message: line.message,
              sourceFile,
              lineNumber: line.lineNumber,
            })

            nextEventOrder += 1
          }
        },
      )

      if (analysis.recognizedEntries === 0) {
        throw new Error(
          'No recognisable Minecraft server log entries were found.',
        )
      }

      totalTimestampedEntries += analysis.timestampedEntries
      totalNonTimestampedEntries += analysis.nonTimestampedEntries

      allEvents.push(...fileEvents)
      validFiles.push(file)
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'could not read the log file'

      skippedFiles.push(`${file.name}: ${reason}`)
    }
  }

  if (validFiles.length === 0) {
    return {
      files: [],
      summary: '',
      error:
        'No readable Minecraft server log files were found. Check that the selected ' +
        'files contain Minecraft server logs and that compressed archives are valid gzip files.' +
        createFailureDetails(skippedFiles),
    }
  }

  const sessions = reconstructPlayerSessions(
    'validation',
    allEvents,
  )

  const warnings: string[] = []

  const skippedWarning = createSkippedFilesWarning(
    'log',
    skippedFiles,
  )

  if (skippedWarning) warnings.push(skippedWarning)

  if (totalTimestampedEntries === 0) {
    warnings.push(
      'No timestamps could be extracted. Events were ordered by archive filename and line position; ' +
        'accurate session durations cannot be calculated.',
    )
  }

  if (sessions.rejectedOutOfOrderSessions > 0) {
    warnings.push(
      `${pluralize(
        sessions.rejectedOutOfOrderSessions,
        'join/leave pair has',
        'join/leave pairs have',
      )} timestamps in the wrong order. The sessions remain matched, but their durations are unavailable.`,
    )
  }

  if (sessions.unmatchedJoins > 0) {
    warnings.push(
      `${pluralize(
        sessions.unmatchedJoins,
        'join has',
        'joins have',
      )} no matching leave in the selected archives.`,
    )
  }

  if (sessions.unmatchedLeaves > 0) {
    warnings.push(
      `${pluralize(
        sessions.unmatchedLeaves,
        'leave has',
        'leaves have',
      )} no preceding join in the selected archives.`,
    )
  }

  const summary =
    `Validated ${validFiles.length} log file(s): ` +
    `${pluralize(
      totalTimestampedEntries,
      'timestamped entry',
      'timestamped entries',
    )} and ` +
    `${pluralize(
      totalNonTimestampedEntries,
      'non-timestamped entry',
      'non-timestamped entries',
    )}. ` +
    `${pluralize(sessions.joins, 'join', 'joins')}, ` +
    `${pluralize(sessions.leaves, 'leave', 'leaves')}; ` +
    `${pluralize(
      sessions.matchedSessions,
      'matched session',
      'matched sessions',
    )}, ` +
    `${pluralize(
      sessions.unmatchedJoins,
      'unmatched join',
      'unmatched joins',
    )}, ` +
    `${pluralize(
      sessions.unmatchedLeaves,
      'unmatched leave',
      'unmatched leaves',
    )}.`

  return createValidationResult(
    validFiles,
    summary,
    warnings,
  )
}
