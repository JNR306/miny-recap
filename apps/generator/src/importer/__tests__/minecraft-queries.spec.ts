import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceFileRecord, StoredImportSummary } from '../database-types'
import type { ParsedLogLineWithSource } from '../minecraft-log-parser'

const mocks = {
  openDatabase: vi.fn(),
  getRecordsByIndex: vi.fn(),
  processMinecraftLogFile: vi.fn(),
}

let queries: typeof import('../minecraft-queries')
const database = { close: vi.fn() } as unknown as IDBDatabase

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.doMock('../indexed-db', () => ({
    openDatabase: mocks.openDatabase,
    getRecordsByIndex: mocks.getRecordsByIndex,
  }))
  vi.doMock('../minecraft-log-parser', () => ({
    compareLogSources: (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path, undefined, { numeric: true }),
    isSupportedLogArchivePath: (path: string) => /^logs\/\d{4}-\d{2}-\d{2}-\d+\.log\.gz$/.test(path),
    normalizePlayerName: (name: string) => name.trim().toLowerCase(),
    tokenize: (value: string) => [...new Set(value.toLowerCase().match(/[\p{L}\p{N}_:.-]+/gu) ?? [])],
    processMinecraftLogFile: mocks.processMinecraftLogFile,
  }))
  queries = await import('../minecraft-queries')

  mocks.openDatabase.mockResolvedValue(database)
  mocks.getRecordsByIndex.mockResolvedValue([])
  vi.stubGlobal('IDBKeyRange', {
    only: (value: unknown) => ({ value }),
    lowerBound: (value: number) => ({ lowerBound: value }),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../indexed-db')
  vi.doUnmock('../minecraft-log-parser')
})

describe('Minecraft database queries', () => {
  it('queries statistics using a normalized UUID', async () => {
    const records = [{ id: 'stat-1' }]
    mocks.getRecordsByIndex.mockResolvedValue(records)

    await expect(queries.getPlayerStatistics('import-1', 'ABCDEFAB-0000-0000-0000-000000000000'))
      .resolves.toBe(records)

    expect(mocks.getRecordsByIndex).toHaveBeenCalledWith(
      database, 'statistics', 'byImportUuid',
      { value: ['import-1', 'abcdefab-0000-0000-0000-000000000000'] },
    )
    expect(database.close).toHaveBeenCalledOnce()
  })

  it('loads advancements, sessions and page data from their indexes', async () => {
    mocks.getRecordsByIndex.mockResolvedValue([
      { id: 'later', joinedAt: 20 },
      { id: 'earlier', joinedAt: 10 },
    ])

    await queries.getPlayerAdvancements('import-1', 'ABCDEFAB-0000-0000-0000-000000000000')
    const sessions = await queries.getPlayerSessions('import-1', ' Steve ')
    await queries.getPlayerPageData('import-1', 'uuid:player')
    await queries.getImportPageData('import-1')
    await queries.getImportPageDataByType('import-1', 'overview' as never)

    expect(mocks.getRecordsByIndex).toHaveBeenNthCalledWith(1,
      database, 'advancements', 'byImportUuid',
      { value: ['import-1', 'abcdefab-0000-0000-0000-000000000000'] },
    )
    expect(sessions.map((session) => session.id)).toEqual(['earlier', 'later'])
    expect(mocks.getRecordsByIndex).toHaveBeenNthCalledWith(2,
      database, 'sessions', 'byImportPlayer', { value: ['import-1', 'steve'] },
    )
    expect(mocks.getRecordsByIndex).toHaveBeenNthCalledWith(3,
      database, 'pageData', 'byImportPlayer', { value: ['import-1', 'uuid:player'] },
    )
    expect(mocks.getRecordsByIndex).toHaveBeenNthCalledWith(4,
      database, 'pageData', 'byImportId', 'import-1',
    )
    expect(mocks.getRecordsByIndex).toHaveBeenNthCalledWith(5,
      database, 'pageData', 'byImportPageType', { value: ['import-1', 'overview'] },
    )
  })

  it('does not open the database for an empty search', async () => {
    await expect(queries.searchLogEntries('import-1', '   ')).resolves.toEqual([])
    expect(mocks.openDatabase).not.toHaveBeenCalled()
  })

  it('sorts player log events by timestamp and then archive order', async () => {
    const records = [
      { id: 'later', timestamp: 2000, sourceFile: 'logs/2026-12-24-1.log.gz', lineNumber: 1 },
      { id: 'earlier', timestamp: 1000, sourceFile: 'logs/2026-12-24-1.log.gz', lineNumber: 2 },
    ]
    mocks.getRecordsByIndex.mockResolvedValue(records)

    const result = await queries.getPlayerLogEvents('import-1', '  Steve  ')

    expect(result.map((record) => record.id)).toEqual(['earlier', 'later'])
    expect(mocks.getRecordsByIndex).toHaveBeenCalledWith(
      database, 'logEvents', 'byImportPlayer', { value: ['import-1', 'steve'] },
    )
  })

  it('sorts all import log events using timestamps and archive ordering', async () => {
    mocks.getRecordsByIndex.mockResolvedValue([
      { id: 'second', timestamp: null, sourceFile: 'logs/2026-12-24-2.log.gz', lineNumber: 1 },
      { id: 'first', timestamp: null, sourceFile: 'logs/2026-12-24-1.log.gz', lineNumber: 1 },
    ])

    const result = await queries.getImportLogEvents('import-1')
    expect(result.map((record) => record.id)).toEqual(['first', 'second'])
  })

  it('searches only supported archives and applies every query token', async () => {
    const sources = [
      { id: 'a', name: '2026-12-24-1.log.gz', path: 'logs/2026-12-24-1.log.gz', compressed: true },
      { id: 'b', name: '2026-12-24-2.log.gz', path: 'logs/2026-12-24-2.log.gz', compressed: true },
      { id: 'latest', name: 'latest.log.gz', path: 'logs/latest.log.gz', compressed: true },
    ] as unknown as SourceFileRecord[]
    mocks.getRecordsByIndex.mockResolvedValue(sources)
    mocks.processMinecraftLogFile.mockImplementation(async (
      _blob: Blob,
      source: SourceFileRecord,
      _compressed: boolean,
      onLine: (line: ParsedLogLineWithSource) => void | Promise<void>,
    ) => {
      const timestamp = source.id === 'a' ? 2000 : 1000
      await onLine({
        raw: '[10:00:00] Steve joined the game',
        message: 'Steve joined the game',
        date: '2026-12-24',
        time: '10:00:00',
        timestamp,
        timestampEstimated: true,
        timestampPresent: true,
        level: 'INFO',
        player: 'Steve',
        eventType: 'join',
        lineNumber: 1,
      })
      await onLine({
        raw: 'Steve left the game',
        message: 'Steve left the game',
        date: null,
        time: null,
        timestamp: null,
        timestampEstimated: false,
        timestampPresent: false,
        level: null,
        player: 'Steve',
        eventType: 'leave',
        lineNumber: 2,
      })
    })

    const result = await queries.searchLogEntries('import-1', 'STEVE joined', 10)

    expect(mocks.processMinecraftLogFile).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(2)
    expect(result.map((record) => record.timestamp)).toEqual([1000, 2000])
    expect(result.every((record) => record.eventType === 'join')).toBe(true)
  })

  it('returns the latest complete import with defaults for older summaries', async () => {
    const older = { importId: 'old', status: 'complete', createdAt: 1 } as StoredImportSummary
    const latest = { importId: 'new', status: 'complete', createdAt: 2 } as StoredImportSummary
    const pending = { importId: 'pending', status: 'matching', createdAt: 3 } as StoredImportSummary
    mocks.getRecordsByIndex.mockResolvedValue([older, latest, pending])

    const result = await queries.getLatestLocalImport()

    expect(result).toMatchObject({
      importId: 'new',
      pagePlayerCount: 0,
      generatedPageCount: 0,
      logEventCount: 0,
      sessionCount: 0,
      unmatchedJoins: 0,
      unmatchedLeaves: 0,
      invalidDurationSessions: 0,
    })
  })
})
