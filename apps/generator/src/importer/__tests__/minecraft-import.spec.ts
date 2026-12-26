// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportSelection } from '../database-types'

const mocks = {
  openDatabase: vi.fn(),
  writeBatch: vi.fn(),
  removeImportData: vi.fn(),
}

let importMinecraftData: typeof import('../minecraft-import').importMinecraftData
const UUID = '123e4567-e89b-12d3-a456-426614174000'
const database = { close: vi.fn() } as unknown as IDBDatabase

function jsonFile(name: string, folder: string, value: unknown): File {
  const file = new File([JSON.stringify(value)], name, { type: 'application/json' })
  Object.defineProperty(file, 'webkitRelativePath', { value: `${folder}/${name}` })
  return file
}

async function logArchive(): Promise<File> {
  const text = [
    `[10:00:00] [Server thread/INFO]: UUID of player Steve is ${UUID}`,
    '[10:01:00] [Server thread/INFO]: Steve joined the game',
    '[10:11:00] [Server thread/INFO]: Steve left the game',
  ].join('\n')
  const compressed = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  const file = new File([await new Response(compressed).arrayBuffer()], '2026-12-24-1.log.gz')
  Object.defineProperty(file, 'webkitRelativePath', { value: `logs/${file.name}` })
  return file
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.doMock('../indexed-db', () => ({
    BATCH_SIZE: 2,
    createId: (...parts: string[]) => JSON.stringify(parts),
    openDatabase: mocks.openDatabase,
    writeBatch: mocks.writeBatch,
    writeBatches: async (db: IDBDatabase, store: string, records: object[]) => {
      for (let offset = 0; offset < records.length; offset += 2) {
        await mocks.writeBatch(db, store, records.slice(offset, offset + 2))
      }
    },
    removeImportData: mocks.removeImportData,
  }))
  const module = await import('../minecraft-import')
  importMinecraftData = module.importMinecraftData

  mocks.openDatabase.mockResolvedValue(database)
  mocks.writeBatch.mockResolvedValue(undefined)
  mocks.removeImportData.mockResolvedValue(undefined)
  vi.stubGlobal('crypto', { randomUUID: () => 'import-1' })
  vi.stubGlobal('IDBKeyRange', { lowerBound: (value: number) => ({ lowerBound: value }) })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../indexed-db')
})

describe('Minecraft import pipeline', () => {
  it('imports statistics and dated logs, ignores unsupported logs and matches the player', async () => {
    const statistics = jsonFile(`${UUID}.json`, 'stats', {
      stats: { 'minecraft:custom': { 'minecraft:play_time': 120 } },
    })
    const advancements = jsonFile(`${UUID}.json`, 'advancements', {
      DataVersion: 4189,
      'minecraft:story/root': { criteria: { crafting_table: null }, done: true },
    })
    const logs = await logArchive()
    const ignored = new File(['ignored'], 'latest.log.gz')
    Object.defineProperty(ignored, 'webkitRelativePath', { value: 'logs/latest.log.gz' })
    const selection: ImportSelection = {
      statistics: [statistics],
      advancements: [advancements],
      logs: [ignored, logs],
    }

    const result = await importMinecraftData(selection)

    expect(result.summary).toMatchObject({
      importId: 'import-1',
      playerCount: 1,
      statisticsEntries: 1,
      advancementEntries: 1,
      advancementCriteria: 1,
      logEventCount: 2,
      sessionCount: 1,
      matchedSessions: 1,
      unmatchedJoins: 0,
      unmatchedLeaves: 0,
      sourceFiles: 3,
    })
    expect(result.unmatchedPlayers).toEqual([])
    expect(result.availablePlayerNames).toEqual([])

    const stores = mocks.writeBatch.mock.calls.map((call: unknown[]) => call[1])
    expect(stores).toContain('statistics')
    expect(stores).toContain('advancements')
    expect(stores).toContain('advancementCriteria')
    expect(stores).toContain('logEvents')
    expect(stores).toContain('sessions')
    expect(stores).toContain('players')
    expect(stores).toContain('imports')
    expect(stores).not.toContain('logs')
    expect(database.close).toHaveBeenCalledOnce()
  })

  it('removes partial import data when a selected statistics file is invalid', async () => {
    const invalid = new File(['not json'], `${UUID}.json`)
    Object.defineProperty(invalid, 'webkitRelativePath', { value: `stats/${invalid.name}` })

    await expect(importMinecraftData({ statistics: [invalid], advancements: [], logs: [] }))
      .rejects.toThrow('could not be parsed')

    expect(mocks.removeImportData).toHaveBeenCalledWith(database, 'import-1')
    expect(database.close).toHaveBeenCalledOnce()
  })
})
