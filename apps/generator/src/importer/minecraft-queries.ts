
import type {
  AdvancementRecord,
  LogEntryRecord,
  LogEventRecord,
  SourceFileRecord,
  StatisticRecord,
  StoredImportSummary,
} from './database-types'

import {
  compareLogSources,
  normalizePlayerName,
  processMinecraftLogFile,
  tokenize,
} from './minecraft-log-parser'

import {
  getRecordsByIndex,
  openDatabase,
} from './indexed-db'

import type {
  PlayerSessionRecord,
} from './session-reconstruction'

import type {
  PlayerPageType,
  StoredPlayerPageData,
} from '../../../../packages/schemas/src/pages'

async function withDatabase<T>(
  operation: (database: IDBDatabase) => Promise<T>,
): Promise<T> {
  const database = await openDatabase()

  try {
    return await operation(database)
  } finally {
    database.close()
  }
}

function isLatestLogPath(path: string): boolean {
  return /(?:^|\/)latest\.(?:log|json|jsonl|ndjson|txt)(?:\.\d+)?(?:\.gz)?$/i.test(
    path,
  )
}

function compareLogEntries(
  a: Pick<LogEntryRecord, 'timestamp' | 'sourceFile' | 'lineNumber'>,
  b: Pick<LogEntryRecord, 'timestamp' | 'sourceFile' | 'lineNumber'>,
): number {
  return (
    (a.timestamp ?? Number.NEGATIVE_INFINITY) -
      (b.timestamp ?? Number.NEGATIVE_INFINITY) ||
    a.sourceFile.localeCompare(b.sourceFile) ||
    a.lineNumber - b.lineNumber
  )
}

export function getPlayerStatistics(
  importId: string,
  uuid: string,
): Promise<StatisticRecord[]> {
  return withDatabase((database) =>
    getRecordsByIndex<StatisticRecord>(
      database,
      'statistics',
      'byImportUuid',
      IDBKeyRange.only([importId, uuid.toLowerCase()]),
    ),
  )
}

export function getPlayerAdvancements(
  importId: string,
  uuid: string,
): Promise<AdvancementRecord[]> {
  return withDatabase((database) =>
    getRecordsByIndex<AdvancementRecord>(
      database,
      'advancements',
      'byImportUuid',
      IDBKeyRange.only([importId, uuid.toLowerCase()]),
    ),
  )
}

export async function getPlayerSessions(
  importId: string,
  playerName: string,
): Promise<PlayerSessionRecord[]> {
  return withDatabase(async (database) => {
    const records = await getRecordsByIndex<PlayerSessionRecord>(
      database,
      'sessions',
      'byImportPlayer',
      IDBKeyRange.only([
        importId,
        normalizePlayerName(playerName),
      ]),
    )

    return records.sort(
      (a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0),
    )
  })
}

export async function getPlayerLogEvents(
  importId: string,
  playerName: string,
): Promise<LogEventRecord[]> {
  return withDatabase(async (database) => {
    const records = await getRecordsByIndex<LogEventRecord>(
      database,
      'logEvents',
      'byImportPlayer',
      IDBKeyRange.only([
        importId,
        normalizePlayerName(playerName),
      ]),
    )

    return records.sort(compareLogEntries)
  })
}

export async function getImportLogEvents(
  importId: string,
): Promise<LogEventRecord[]> {
  return withDatabase(async (database) => {
    const records = await getRecordsByIndex<LogEventRecord>(
      database,
      'logEvents',
      'byImportId',
      importId,
    )

    return records.sort(compareLogEntries)
  })
}

export function getPlayerPageData(
  importId: string,
  playerKey: string,
): Promise<StoredPlayerPageData[]> {
  return withDatabase((database) =>
    getRecordsByIndex<StoredPlayerPageData>(
      database,
      'pageData',
      'byImportPlayer',
      IDBKeyRange.only([importId, playerKey]),
    ),
  )
}

export function getImportPageData(
  importId: string,
): Promise<StoredPlayerPageData[]> {
  return withDatabase((database) =>
    getRecordsByIndex<StoredPlayerPageData>(
      database,
      'pageData',
      'byImportId',
      importId,
    ),
  )
}

export function getImportPageDataByType(
  importId: string,
  pageType: PlayerPageType,
): Promise<StoredPlayerPageData[]> {
  return withDatabase((database) =>
    getRecordsByIndex<StoredPlayerPageData>(
      database,
      'pageData',
      'byImportPageType',
      IDBKeyRange.only([importId, pageType]),
    ),
  )
}

export async function searchLogEntries(
  importId: string,
  query: string,
  limit = 100,
): Promise<LogEntryRecord[]> {
  const tokens = tokenize(query)

  if (tokens.length === 0) return []

  const maxResults = Number.isFinite(limit)
    ? Math.max(1, Math.floor(limit))
    : 100

  return withDatabase(async (database) => {
    const sourceFiles = await getRecordsByIndex<SourceFileRecord>(
      database,
      'sourceFiles',
      'byImportType',
      IDBKeyRange.only([importId, 'logs']),
    )

    const archivedFiles = sourceFiles
      .filter((sourceFile) => !isLatestLogPath(sourceFile.path))
      .sort(compareLogSources)

    const matchingRecords: LogEntryRecord[] = []

    for (const sourceFile of archivedFiles) {
      const fileMatches: LogEntryRecord[] = []

      await processMinecraftLogFile(
        sourceFile.blob,
        sourceFile,
        sourceFile.compressed,
        (line) => {
          const searchableTokens = new Set(
            tokenize(`${line.raw} ${line.message}`),
          )

          if (!tokens.every((token) => searchableTokens.has(token))) {
            return
          }

          fileMatches.push({
            id: JSON.stringify([
              importId,
              sourceFile.id,
              String(line.lineNumber),
            ]),
            importId,
            sourceFile: sourceFile.path,
            lineNumber: line.lineNumber,
            message: line.message,
            date: line.date,
            time: line.time,
            timestamp: line.timestamp,
            timestampEstimated: line.timestampEstimated,
            level: line.level,
            player: line.player,
            eventType: line.eventType,
            timestampPresent: line.timestampPresent,
          })

          // A single large log should not require keeping every match in memory.
          if (fileMatches.length > maxResults) {
            fileMatches.shift()
          }
        },
      )

      // Timestamps are already resolved by the parser.
      matchingRecords.push(...fileMatches)

      matchingRecords.sort(compareLogEntries)

      if (matchingRecords.length > maxResults) {
        matchingRecords.length = maxResults
      }
    }

    return matchingRecords
  })
}

export async function getLatestLocalImport(): Promise<StoredImportSummary | null> {
  return withDatabase(async (database) => {
    const imports = await getRecordsByIndex<StoredImportSummary>(
      database,
      'imports',
      'byCreatedAt',
      IDBKeyRange.lowerBound(0),
    )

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
  })
}
