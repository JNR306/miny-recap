import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogEventRecord, PlayerRecord, StoredImportSummary } from '../database-types'

const mocks = {
  openDatabase: vi.fn(),
  getRecordsByIndex: vi.fn(),
  writeBatch: vi.fn(),
  generatePlayerPageData: vi.fn(),
}

let completePlayerMatching: typeof import('../minecraft-player-pages').completePlayerMatching
const UUID = '123e4567-e89b-12d3-a456-426614174000'
const OTHER_UUID = '223e4567-e89b-12d3-a456-426614174000'
const database = { close: vi.fn() } as unknown as IDBDatabase

function manifest(): StoredImportSummary {
  return {
    importId: 'import-1',
    playerCount: 1,
    pagePlayerCount: 0,
    generatedPageCount: 0,
    statisticsEntries: 1,
    advancementEntries: 0,
    advancementCriteria: 0,
    logEntries: 0,
    logEventCount: 1,
    sessionCount: 0,
    matchedSessions: 0,
    openSessions: 0,
    unmatchedJoins: 0,
    unmatchedLeaves: 0,
    invalidDurationSessions: 0,
    sourceFiles: 1,
    createdAt: 1,
    completedAt: null,
    status: 'matching',
  }
}

function player(uuid: string): PlayerRecord {
  return { id: uuid, importId: 'import-1', uuid, playerName: null, statisticsFiles: 1, advancementFiles: 0 }
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.doMock('../indexed-db', () => ({
    openDatabase: mocks.openDatabase,
    getRecordsByIndex: mocks.getRecordsByIndex,
    writeBatch: mocks.writeBatch,
    writeBatches: async (db: IDBDatabase, store: string, records: object[]) => {
      for (let offset = 0; offset < records.length; offset += 500) {
        await mocks.writeBatch(db, store, records.slice(offset, offset + 500))
      }
    },
  }))
  vi.doMock('../../analyzer/player-page-generator', () => ({
    generatePlayerPageData: mocks.generatePlayerPageData,
  }))
  const module = await import('../minecraft-player-pages')
  completePlayerMatching = module.completePlayerMatching

  mocks.openDatabase.mockResolvedValue(database)
  mocks.writeBatch.mockResolvedValue(undefined)
  mocks.generatePlayerPageData.mockResolvedValue([{ id: 'page-1' }])
  mocks.getRecordsByIndex.mockImplementation(async (_db: IDBDatabase, store: string) => {
    if (store === 'imports') return [manifest()]
    if (store === 'players') return [player(UUID)]
    if (store === 'logEvents') return [] satisfies LogEventRecord[]
    return []
  })
  vi.stubGlobal('IDBKeyRange', { lowerBound: (value: number) => ({ lowerBound: value }) })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../indexed-db')
  vi.doUnmock('../../analyzer/player-page-generator')
})

describe('player matching and page generation', () => {
  it('rejects duplicate names assigned to different UUIDs', async () => {
    mocks.getRecordsByIndex.mockImplementation(async (_db: IDBDatabase, store: string) => {
      if (store === 'imports') return [manifest()]
      if (store === 'players') return [player(UUID), player(OTHER_UUID)] satisfies PlayerRecord[]
      return []
    })

    await expect(completePlayerMatching('import-1', { [UUID]: 'Steve', [OTHER_UUID]: 'steve' }))
      .rejects.toThrow('assigned to more than one UUID')
    expect(mocks.generatePlayerPageData).not.toHaveBeenCalled()
    expect(database.close).toHaveBeenCalledOnce()
  })

  it('generates pages for resolved UUIDs and remaining log-only players', async () => {
    const events = [
      { id: 'join-1', importId: 'import-1', sourceFile: 'logs/a', lineNumber: 1, player: 'Steve', playerKey: 'steve', eventType: 'join', message: 'Steve joined', date: null, time: null, timestamp: null, timestampEstimated: false, level: null },
      { id: 'join-2', importId: 'import-1', sourceFile: 'logs/a', lineNumber: 2, player: 'Alex', playerKey: 'alex', eventType: 'join', message: 'Alex joined', date: null, time: null, timestamp: null, timestampEstimated: false, level: null },
    ] satisfies LogEventRecord[]
    mocks.getRecordsByIndex.mockImplementation(async (_db: IDBDatabase, store: string) => {
      if (store === 'imports') return [manifest()]
      if (store === 'players') return [player(UUID)]
      if (store === 'logEvents') return events
      return []
    })

    const result = await completePlayerMatching('import-1', { [UUID]: 'Steve' })
    const identities = mocks.generatePlayerPageData.mock.calls[0]![2]

    expect(identities).toEqual([
      { key: `uuid:${UUID}`, uuid: UUID, name: 'Steve' },
      { key: 'name:alex', uuid: null, name: 'Alex' },
    ])
    expect(result).toMatchObject({ pagePlayerCount: 2, generatedPageCount: 1 })
    expect(mocks.writeBatch).toHaveBeenCalledWith(database, 'players', [expect.objectContaining({ uuid: UUID, playerName: 'Steve' })])
    expect(mocks.writeBatch).toHaveBeenCalledWith(database, 'pageData', [{ id: 'page-1' }])
    expect(mocks.writeBatch).toHaveBeenCalledWith(database, 'imports', [expect.objectContaining({ status: 'complete' })])
    expect(database.close).toHaveBeenCalledOnce()
  })

  it('requires every player to have a name', async () => {
    await expect(completePlayerMatching('import-1', {})).rejects.toThrow('Please assign a player name')
    expect(mocks.generatePlayerPageData).not.toHaveBeenCalled()
  })
})
