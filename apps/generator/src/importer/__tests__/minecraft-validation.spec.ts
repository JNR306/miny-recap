import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import {
  validateAdvancementsDirectory,
  validateLogsDirectory,
  validateStatisticsDirectory,
} from '../minecraft-validation'

const TEST_UUID = '123e4567-e89b-12d3-a456-426614174000'
const TEST_MODIFIED = new Date('2026-12-24T12:00:00Z').getTime()

function createTestFile(
  name: string,
  relativePath: string,
  content: string,
): File {
  const bytes = new TextEncoder().encode(content)

  return {
    name,
    size: bytes.length,
    lastModified: TEST_MODIFIED,
    webkitRelativePath: relativePath,
    text: async () => content,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      }),
  } as File
}

async function createGzipTestFile(
  name: string,
  relativePath: string,
  content: string,
): Promise<File> {
  const compressedBytes = new Uint8Array(gzipSync(content))

  return {
    name,
    size: compressedBytes.byteLength,
    lastModified: TEST_MODIFIED,
    webkitRelativePath: relativePath,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(compressedBytes)
          controller.close()
        },
      }),
  } as File
}

describe('Minecraft statistics validation', () => {
  it('accepts a valid player statistics file', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        stats: {
          'minecraft:custom': {
            'minecraft:play_time': 1200,
            'minecraft:leave_game': 4,
          },
          'minecraft:mined': {
            'minecraft:stone': 25,
          },
        },
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('3 recorded statistic entries')
  })

  it('rejects JSON without the required stats object', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        player: {},
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('"stats" object')
  })

  it('ignores unrelated and nested files', async () => {
    const validFile = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({ stats: {} }),
    )

    const unrelatedFile = createTestFile(
      'readme.txt',
      'stats/readme.txt',
      'Not a Minecraft statistics file',
    )

    const nestedFile = createTestFile(
      'ignored.json',
      'stats/backup/ignored.json',
      JSON.stringify({ invalid: true }),
    )

    const result = await validateStatisticsDirectory([
      validFile,
      unrelatedFile,
      nestedFile,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([validFile])
  })
})

describe('Minecraft advancement validation', () => {
  it('accepts player advancement files with DataVersion metadata', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        'minecraft:story/root': {
          criteria: {
            'minecraft:crafting_table': '2026-12-20 12:30:00 +0100',
          },
          done: true,
        },
        'minecraft:story/mine_stone': {
          criteria: {},
          done: false,
        },
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('1 completed advancements')
    expect(result.summary).toContain('0 recipe entries')
  })

  it('counts recipe entries and unlocked recipes separately', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        'minecraft:story/root': {
          criteria: {
            'minecraft:crafting_table': '2026-12-20 12:30:00 +0100',
          },
          done: true,
        },
        'minecraft:recipes/building_blocks/acacia_planks': {
          criteria: {
            has_the_recipe: '2026-12-20 12:31:00 +0100',
          },
          done: true,
        },
        'minecraft:recipes/building_blocks/dark_oak_planks': {
          criteria: {},
          done: false,
        },
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('1 completed advancements')
    expect(result.summary).toContain('2 recipe entries (1 unlocked)')
  })

  it('accepts empty advancement files', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.warning).toContain(
      'No completed advancements or recipe unlocks',
    )
  })

  it('rejects advancement progress without criteria', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        'minecraft:story/root': {
          done: true,
        },
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('"criteria" object')
  })
})

describe('Minecraft server log validation', () => {
  it('pairs normal Paper join and leave events', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[12:30:00] [Server thread/INFO]: Steve lost connection: Disconnected',
        '[12:30:00] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('1 join, 1 leave')
    expect(result.summary).toContain('1 matched session')
    expect(result.summary).toContain('0 unmatched joins')
    expect(result.summary).toContain('0 unmatched leaves')
  })

  it('recognises current Paper System chat join and leave messages', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[17:37:58] [Server thread/INFO]: System chat: Steve joined the game',
        '[17:40:25] [Server thread/INFO]: Steve lost connection: Timed out',
        '[17:40:25] [Server thread/INFO]: System chat: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 matched session')
  })

  it('does not count lost connection as a separate leave', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[12:30:00] [Server thread/INFO]: Steve lost connection: Disconnected',
        '[12:30:01] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 join, 1 leave')
    expect(result.summary).toContain('1 matched session')
  })

  it('deduplicates Paper and Velocity events for the same player', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[12:00:01] [Netty Worker/INFO]: [connected player] Steve (/127.0.0.1:12345) has connected',
        '[12:30:00] [Netty Worker/INFO]: [connected player] Steve (/127.0.0.1:12345) has disconnected: Disconnected',
        '[12:30:01] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 join, 1 leave')
    expect(result.summary).toContain('1 matched session')
  })

  it('recognises BungeeCord connection messages', async () => {
    const file = createTestFile(
      'proxy.log',
      'logs/proxy.log',
      [
        '[12:00:00] [INFO]: [Steve] <-> InitialHandler has connected',
        '[12:30:00] [INFO]: [Steve] disconnected with: Disconnected',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 join, 1 leave')
    expect(result.summary).toContain('1 matched session')
  })

  it('reports unmatched joins and leaves instead of forcing pairs', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[12:00:00] [Server thread/INFO]: Alex joined the game',
        '[12:10:00] [Server thread/INFO]: Bob left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 join, 1 leave')
    expect(result.summary).toContain('0 matched sessions')
    expect(result.summary).toContain('1 unmatched join')
    expect(result.summary).toContain('1 unmatched leave')
    expect(result.warning).toContain('no matching leave')
    expect(result.warning).toContain('no preceding join')
  })

  it('reports players still online at the end of the selected logs', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      '[12:00:00] [Server thread/INFO]: Steve joined the game',
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 unmatched join')
    expect(result.summary).toContain('0 unmatched leaves')
    expect(result.warning).toContain('may still have been online')
  })

  it('distinguishes timestamped and non-timestamped entries', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 timestamped entry')
    expect(result.summary).toContain('1 non-timestamped entry')
    expect(result.summary).toContain('1 matched session')
  })

  it('accepts archived Paper log files', async () => {
    const first = createTestFile(
      '2026-12-24-10.log',
      'logs/2026-12-24-10.log',
      '[12:00:00] [Server thread/INFO]: Steve joined the game',
    )

    const second = createTestFile(
      '2026-12-24-11.log',
      'logs/2026-12-24-11.log',
      '[12:30:00] [Server thread/INFO]: Steve left the game',
    )

    const result = await validateLogsDirectory([second, first])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 matched session')
  })

  it('reads compressed Paper log archives', async () => {
    const file = await createGzipTestFile(
      '2026-12-24-11.log.gz',
      'logs/2026-12-24-11.log.gz',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[12:30:00] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('1 matched session')
  })

  it('accepts Forge-style dated log prefixes', async () => {
    const file = createTestFile(
      'debug.log',
      'logs/debug.log',
      [
        '[24Dec2026 12:00:00.000] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: Steve joined the game',
        '[24Dec2026 12:30:00.000] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 matched session')
  })

  it('accepts ISO timestamp log formats', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      [
        '2026-12-24T12:00:00.000Z [Server thread/INFO]: Steve joined the game',
        '2026-12-24T12:30:00.000Z [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 matched session')
  })

  it('accepts Docker-style JSON Lines', async () => {
    const file = createTestFile(
      'server.jsonl',
      'logs/server.jsonl',
      [
        JSON.stringify({
          log: '[12:00:00] [Server thread/INFO]: Steve joined the game\n',
          stream: 'stdout',
          time: '2026-12-24T12:00:00.000Z',
        }),
        JSON.stringify({
          log: '[12:30:00] [Server thread/INFO]: Steve left the game\n',
          stream: 'stdout',
          time: '2026-12-24T12:30:00.000Z',
        }),
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 matched session')
  })

  it('accepts Log4j JSON records with instant timestamps', async () => {
    const file = createTestFile(
      'server.jsonl',
      'logs/server.jsonl',
      [
        JSON.stringify({
          instant: {
            epochSecond: 1766577600,
            nanoOfSecond: 0,
          },
          level: 'INFO',
          message: 'Steve joined the game',
        }),
        JSON.stringify({
          instant: {
            epochSecond: 1766579400,
            nanoOfSecond: 0,
          },
          level: 'INFO',
          message: 'Steve left the game',
        }),
      ].join('\n'),
    )

    const result = await validateLogsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('2 timestamped entries')
    expect(result.summary).toContain('1 matched session')
  })

  it('ignores nested log files and unrelated files', async () => {
    const validFile = createTestFile(
      'latest.log',
      'logs/latest.log',
      '[12:00:00] [Server thread/INFO]: Server started',
    )

    const nestedFile = createTestFile(
      'plugin.log',
      'logs/plugin/plugin.log',
      'Not a server log',
    )

    const unrelatedFile = createTestFile(
      'readme.txt',
      'logs/readme.txt',
      'Additional information',
    )

    const result = await validateLogsDirectory([
      validFile,
      nestedFile,
      unrelatedFile,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([validFile])
  })

  it('rejects files without recognizable log entries', async () => {
    const file = createTestFile(
      'latest.log',
      'logs/latest.log',
      'This is not a Minecraft server log.',
    )

    const result = await validateLogsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('No readable Minecraft server log files')
  })
})
