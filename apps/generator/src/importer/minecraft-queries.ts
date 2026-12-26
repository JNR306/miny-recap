import type {
  AdvancementRecord,
  LogEntryRecord,
  LogEventRecord,
  SourceFileRecord,
  StatisticRecord,
  StoredImportSummary,
} from './database-types'
import type { PlayerSessionRecord } from './session-reconstruction'
import type { PlayerPageType, StoredPlayerPageData } from '../../../../packages/schemas/src/pages'
import {
  compareLogSources,
  isSupportedLogArchivePath,
  normalizePlayerName,
  processMinecraftLogFile,
  tokenize,
} from './minecraft-log-parser'
import { getRecordsByIndex, openDatabase, type StoreName } from './indexed-db'

async function withDatabase<T>(query: (database: IDBDatabase) => Promise<T>): Promise<T> {
  const database = await openDatabase()
  try {
    return await query(database)
  } finally {
    database.close()
  }
}

function byIndex<T>(
  database: IDBDatabase,
  store: StoreName,
  index: string,
  key: IDBValidKey | IDBKeyRange,
): Promise<T[]> {
  return getRecordsByIndex<T>(database, store, index, key)
}

function compareLogEntries(
  a: Pick<LogEntryRecord, 'timestamp' | 'sourceFile' | 'lineNumber'>,
  b: Pick<LogEntryRecord, 'timestamp' | 'sourceFile' | 'lineNumber'>,
): number {
  if (a.timestamp !== null && b.timestamp !== null && a.timestamp !== b.timestamp) {
    return a.timestamp - b.timestamp
  }
  if (a.timestamp === null && b.timestamp !== null) return 1
  if (a.timestamp !== null && b.timestamp === null) return -1

  const sourceOrder = compareLogSources(
    { name: a.sourceFile.split('/').pop() ?? a.sourceFile, path: a.sourceFile },
    { name: b.sourceFile.split('/').pop() ?? b.sourceFile, path: b.sourceFile },
  )
  return sourceOrder || a.lineNumber - b.lineNumber
}

export const getPlayerStatistics = (importId: string, uuid: string): Promise<StatisticRecord[]> =>
  withDatabase((db) => byIndex<StatisticRecord>(db, 'statistics', 'byImportUuid', IDBKeyRange.only([importId, uuid.toLowerCase()])))

export const getPlayerAdvancements = (importId: string, uuid: string): Promise<AdvancementRecord[]> =>
  withDatabase((db) => byIndex<AdvancementRecord>(db, 'advancements', 'byImportUuid', IDBKeyRange.only([importId, uuid.toLowerCase()])))

export async function getPlayerSessions(importId: string, playerName: string): Promise<PlayerSessionRecord[]> {
  return withDatabase(async (db) => (await byIndex<PlayerSessionRecord>(
    db, 'sessions', 'byImportPlayer', IDBKeyRange.only([importId, normalizePlayerName(playerName)]),
  )).sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0)))
}

export async function getPlayerLogEvents(importId: string, playerName: string): Promise<LogEventRecord[]> {
  return withDatabase(async (db) => (await byIndex<LogEventRecord>(
    db, 'logEvents', 'byImportPlayer', IDBKeyRange.only([importId, normalizePlayerName(playerName)]),
  )).sort(compareLogEntries))
}

export async function getImportLogEvents(importId: string): Promise<LogEventRecord[]> {
  return withDatabase(async (db) => (await byIndex<LogEventRecord>(
    db, 'logEvents', 'byImportId', importId,
  )).sort(compareLogEntries))
}

export const getPlayerPageData = (importId: string, playerKey: string): Promise<StoredPlayerPageData[]> =>
  withDatabase((db) => byIndex<StoredPlayerPageData>(db, 'pageData', 'byImportPlayer', IDBKeyRange.only([importId, playerKey])))

export const getImportPageData = (importId: string): Promise<StoredPlayerPageData[]> =>
  withDatabase((db) => byIndex<StoredPlayerPageData>(db, 'pageData', 'byImportId', importId))

export const getImportPageDataByType = (importId: string, pageType: PlayerPageType): Promise<StoredPlayerPageData[]> =>
  withDatabase((db) => byIndex<StoredPlayerPageData>(db, 'pageData', 'byImportPageType', IDBKeyRange.only([importId, pageType])))

export async function searchLogEntries(importId: string, query: string, limit = 100): Promise<LogEntryRecord[]> {
  const tokens = tokenize(query)
  if (tokens.length === 0) return []
  const maxResults = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 100

  return withDatabase(async (db) => {
    const sourceFiles = await byIndex<SourceFileRecord>(
      db, 'sourceFiles', 'byImportType', IDBKeyRange.only([importId, 'logs']),
    )
    const archives = sourceFiles
      .filter((file) => isSupportedLogArchivePath(file.path))
      .sort(compareLogSources)
    const matches: LogEntryRecord[] = []

    for (const source of archives) {
      const fileMatches: LogEntryRecord[] = []
      await processMinecraftLogFile(source.blob, source, source.compressed, (line) => {
        const searchable = new Set(tokenize(`${line.raw} ${line.message}`))
        if (!tokens.every((token) => searchable.has(token))) return
        fileMatches.push({
          id: JSON.stringify([importId, source.id, String(line.lineNumber)]),
          importId,
          sourceFile: source.path,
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
        if (fileMatches.length > maxResults) fileMatches.shift()
      })

      matches.push(...fileMatches)
      matches.sort(compareLogEntries)
      if (matches.length > maxResults) matches.length = maxResults
    }

    return matches
  })
}

export async function getLatestLocalImport(): Promise<StoredImportSummary | null> {
  return withDatabase(async (db) => {
    const imports = await byIndex<StoredImportSummary>(db, 'imports', 'byCreatedAt', IDBKeyRange.lowerBound(0))
    const latest = imports
      .filter((item) => item.status === 'complete')
      .sort((a, b) => b.createdAt - a.createdAt)[0]
    if (!latest) return null

    return {
      ...latest,
      pagePlayerCount: latest.pagePlayerCount ?? 0,
      generatedPageCount: latest.generatedPageCount ?? 0,
      logEventCount: latest.logEventCount ?? 0,
      sessionCount: latest.sessionCount ?? 0,
      matchedSessions: latest.matchedSessions ?? 0,
      openSessions: latest.openSessions ?? 0,
      unmatchedJoins: latest.unmatchedJoins ?? 0,
      unmatchedLeaves: latest.unmatchedLeaves ?? 0,
      invalidDurationSessions: latest.invalidDurationSessions ?? 0,
    }
  })
}
