import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreparedImportResult } from '../importer'

const mocks = vi.hoisted(() => ({
  validateStatisticsDirectory: vi.fn(),
  validateLogsDirectory: vi.fn(),
  validateAdvancementsDirectory: vi.fn(),
  clearLocalImportDatabase: vi.fn(),
  importMinecraftData: vi.fn(),
  completePlayerMatching: vi.fn(),
  getImportPageDataByType: vi.fn(),
  deleteLocalImportData: vi.fn(),
  generatePlayerStory: vi.fn(),
  encodePlayerStory: vi.fn(),
  createPlayerStoryUrl: vi.fn(),
}))

vi.mock('../importer', () => ({
  clearLocalImportDatabase: mocks.clearLocalImportDatabase,
  completePlayerMatching: mocks.completePlayerMatching,
  deleteLocalImportData: mocks.deleteLocalImportData,
  getImportPageDataByType: mocks.getImportPageDataByType,
  importMinecraftData: mocks.importMinecraftData,
}))

vi.mock('../importer/minecraft-validation', () => ({
  validateStatisticsDirectory: mocks.validateStatisticsDirectory,
  validateLogsDirectory: mocks.validateLogsDirectory,
  validateAdvancementsDirectory: mocks.validateAdvancementsDirectory,
}))

vi.mock('../stories', () => ({ generatePlayerStory: mocks.generatePlayerStory }))
vi.mock('../../../../packages/encoding/src', () => ({
  encodePlayerStory: mocks.encodePlayerStory,
  createPlayerStoryUrl: mocks.createPlayerStoryUrl,
}))

import { createGeneratorImportWorkflow } from './generator-import/workflow'

const testFile = new File(['{}'], 'player.json')

function preparedImport(unmatchedPlayers: PreparedImportResult['unmatchedPlayers'] = []): PreparedImportResult {
  return {
    summary: { importId: 'import-1' } as unknown as PreparedImportResult['summary'],
    unmatchedPlayers,
    availablePlayerNames: [],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.validateStatisticsDirectory.mockResolvedValue({ files: [testFile], summary: 'Valid statistics' })
  mocks.validateLogsDirectory.mockResolvedValue({ files: [], summary: '' })
  mocks.validateAdvancementsDirectory.mockResolvedValue({ files: [], summary: '' })
  mocks.clearLocalImportDatabase.mockResolvedValue(undefined)
  mocks.importMinecraftData.mockResolvedValue(preparedImport())
  mocks.completePlayerMatching.mockResolvedValue({ importId: 'import-1' })
  mocks.getImportPageDataByType.mockResolvedValue([])
  mocks.deleteLocalImportData.mockResolvedValue(undefined)
})

afterEach(() => vi.unstubAllGlobals())

describe('generator import workflow', () => {
  it('validates a selected folder and stores its result', async () => {
    const store = createGeneratorImportWorkflow()
    await store.handleDirectoryChange('statistics', [testFile])

    expect(store.selectedDirectories.value.statistics).toEqual([testFile])
    expect(store.validationSummaries.value.statistics).toBe('Valid statistics')
    expect(store.errors.value.statistics).toBe('')
    expect(store.validating.value.statistics).toBe(false)
  })

  it('clears the folder state and reports a readable error when validation fails', async () => {
    mocks.validateStatisticsDirectory.mockRejectedValue(new Error('read failed'))
    const store = createGeneratorImportWorkflow()
    store.selectedDirectories.value.statistics = [testFile]

    await store.handleDirectoryChange('statistics', [testFile])

    expect(store.selectedDirectories.value.statistics).toEqual([])
    expect(store.errors.value.statistics).toContain('could not be read')
    expect(store.validating.value.statistics).toBe(false)
  })

  it('requires unique, nonempty player names before continuing matching', () => {
    const store = createGeneratorImportWorkflow()
    store.pendingMatch.value = preparedImport([
      { uuid: 'uuid-1', suggestedNames: ['Steve'] },
      { uuid: 'uuid-2', suggestedNames: ['Alex'] },
    ])
    store.playerNameAssignments.value = { 'uuid-1': 'Steve', 'uuid-2': ' steve ' }
    expect(store.canCompletePlayerMatching.value).toBe(false)

    store.playerNameAssignments.value['uuid-2'] = 'Alex'
    expect(store.canCompletePlayerMatching.value).toBe(true)
  })

  it('does not start an import without validated statistics', async () => {
    const store = createGeneratorImportWorkflow()
    await expect(store.startImport()).resolves.toBe('error')
    expect(mocks.importMinecraftData).not.toHaveBeenCalled()
    expect(store.progressError.value).toContain('statistics folder')
  })

  it('imports data, generates no empty stories and removes only that import', async () => {
    const store = createGeneratorImportWorkflow()
    store.selectedDirectories.value.statistics = [testFile]

    await expect(store.startImport()).resolves.toBe('results')

    expect(mocks.clearLocalImportDatabase).toHaveBeenCalledOnce()
    expect(mocks.importMinecraftData).toHaveBeenCalledOnce()
    expect(mocks.completePlayerMatching).toHaveBeenCalledWith('import-1', {}, expect.any(Function))
    expect(mocks.getImportPageDataByType).toHaveBeenCalledWith('import-1', 'player-overview')
    expect(mocks.deleteLocalImportData).toHaveBeenCalledWith('import-1')
    expect(store.progressPercent.value).toBe(100)
    expect(store.recapLinkNotice.value).toContain('No UUID-backed player identities')
  })

  it('creates sorted links only for players with complete slides', async () => {
    mocks.getImportPageDataByType.mockResolvedValue([
      { pageType: 'player-overview', playerUuid: 'uuid-z', playerKey: 'player-z', playerName: 'Zoe' },
      { pageType: 'player-overview', playerUuid: 'uuid-a', playerKey: 'player-a', playerName: 'Ada' },
      { pageType: 'player-overview', playerUuid: 'uuid-b', playerKey: 'player-b', playerName: 'Bob' },
    ])
    mocks.generatePlayerStory.mockImplementation(async (_importId: string, player: { playerKey: string }) => {
      if (player.playerKey === 'player-b') return { incompleteSlides: [], payload: { slides: [] } }
      return {
        incompleteSlides: player.playerKey === 'player-z' ? [{}] : [],
        payload: { slides: [{}] },
      }
    })
    mocks.encodePlayerStory.mockResolvedValue('encoded-story')
    mocks.createPlayerStoryUrl.mockReturnValue('https://viewer.example/story')

    const store = createGeneratorImportWorkflow()
    store.selectedDirectories.value.statistics = [testFile]
    await expect(store.startImport()).resolves.toBe('results')

    expect(store.recapLinks.value.map((link) => link.name)).toEqual(['Ada', 'Zoe'])
    expect(store.recapLinks.value.every((link) => link.url === 'https://viewer.example/story')).toBe(true)
    expect(store.recapLinks.value[0]?.payloadSizeBytes).toBe(
      new TextEncoder().encode('encoded-story').length,
    )
    expect(store.recapLinkNotice.value).toContain('1 incomplete slides')
    expect(store.recapLinkNotice.value).toContain('1 players had no complete slides')
    expect(mocks.generatePlayerStory).toHaveBeenCalledTimes(3)
    expect(mocks.encodePlayerStory).toHaveBeenCalledTimes(2)
    expect(mocks.deleteLocalImportData).toHaveBeenCalledWith('import-1')
  })

  it('pauses for player-name matching and can continue without importing files again', async () => {
    mocks.importMinecraftData.mockResolvedValue(preparedImport([
      { uuid: 'uuid-1', suggestedNames: ['Steve'] },
    ]))
    const store = createGeneratorImportWorkflow()
    store.selectedDirectories.value.statistics = [testFile]

    await expect(store.startImport()).resolves.toBe('matching')
    expect(store.canCompletePlayerMatching.value).toBe(false)

    store.playerNameAssignments.value['uuid-1'] = 'Steve'
    expect(store.canCompletePlayerMatching.value).toBe(true)
    await expect(store.continuePlayerMatching()).resolves.toBe(true)
    expect(mocks.importMinecraftData).toHaveBeenCalledOnce()
    expect(mocks.completePlayerMatching).toHaveBeenCalledWith('import-1', { 'uuid-1': 'Steve' }, expect.any(Function))
  })
})
