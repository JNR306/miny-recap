import { describe, expect, it } from 'vitest'
import { validateStatisticsDirectory } from '../minecraft-validation'

const TEST_UUID = '123e4567-e89b-12d3-a456-426614174000'
const SECOND_UUID = '223e4567-e89b-12d3-a456-426614174000'

function createTestFile(
  name: string,
  relativePath: string,
  content: string,
): File {
  const bytes = new TextEncoder().encode(content)

  return {
    name,
    size: bytes.length,
    lastModified: 0,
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

function createStatisticsFile(
  uuid: string,
  stats: Record<string, unknown>,
  dataVersion?: number,
): File {
  return createTestFile(
    `${uuid}.json`,
    `stats/${uuid}.json`,
    JSON.stringify({
      ...(dataVersion === undefined ? {} : { DataVersion: dataVersion }),
      stats,
    }),
  )
}

describe('Minecraft Java Edition statistics', () => {
  it('accepts a complete standard player statistics file', async () => {
    const file = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': 1200,
        'minecraft:total_world_time': 2400,
        'minecraft:leave_game': 4,
        'minecraft:time_since_rest': 0,
      },
      'minecraft:mined': {
        'minecraft:stone': 250,
        'minecraft:diamond_ore': 12,
      },
      'minecraft:crafted': {
        'minecraft:crafting_table': 3,
      },
      'minecraft:used': {
        'minecraft:iron_pickaxe': 50,
      },
      'minecraft:broken': {
        'minecraft:iron_pickaxe': 2,
      },
      'minecraft:picked_up': {
        'minecraft:diamond': 12,
      },
      'minecraft:dropped': {
        'minecraft:dirt': 5,
      },
      'minecraft:killed': {
        'minecraft:zombie': 20,
      },
      'minecraft:killed_by': {
        'minecraft:skeleton': 3,
      },
    }, 4189)

    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('13 recorded statistic entries')
  })

  it('accepts all standard statistics categories', async () => {
    const categories = [
      'minecraft:custom',
      'minecraft:mined',
      'minecraft:crafted',
      'minecraft:used',
      'minecraft:broken',
      'minecraft:picked_up',
      'minecraft:dropped',
      'minecraft:killed',
      'minecraft:killed_by',
    ]

    const stats = Object.fromEntries(
      categories.map((category) => [
        category,
        {
          'minecraft:stone': 10,
        },
      ]),
    )

    const file = createStatisticsFile(TEST_UUID, stats)
    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('9 recorded statistic entries')
  })

  it('accepts zero-valued statistics', async () => {
    const file = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': 0,
        'minecraft:jump': 0,
      },
    })

    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('2 recorded statistic entries')
  })

  it('accepts an empty statistics object', async () => {
    const file = createStatisticsFile(TEST_UUID, {})
    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.warning).toContain('no recorded statistic entries')
  })

  it('accepts a file without DataVersion', async () => {
    const file = createStatisticsFile(
      TEST_UUID,
      {
        'minecraft:custom': {
          'minecraft:play_time': 1200,
        },
      },
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('1 recorded statistic entry')
  })

  it('does not count DataVersion as a statistic', async () => {
    const file = createStatisticsFile(
      TEST_UUID,
      {
        'minecraft:custom': {
          'minecraft:play_time': 1200,
        },
      },
      4189,
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 recorded statistic entry')
  })

  it('accepts multiple player statistics files', async () => {
    const first = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': 1200,
      },
    })

    const second = createStatisticsFile(SECOND_UUID, {
      'minecraft:mined': {
        'minecraft:stone': 250,
      },
    })

    const result = await validateStatisticsDirectory([first, second])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([first, second])
    expect(result.summary).toContain('2 recorded statistic entries')
  })

  it('rejects a file without the required stats object', async () => {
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

  it('rejects null stats', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        stats: null,
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('"stats" object')
  })

  it('rejects an array instead of a stats object', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
        stats: [],
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('"stats" object')
  })

  it('rejects an invalid DataVersion', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `stats/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: -1,
        stats: {},
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('DataVersion')
  })

  it.each([
    ['negative value', -1],
    ['fractional value', 1.5],
    ['string value', '12'],
    ['null value', null],
  ])('rejects a statistic with a %s', async (_label, value) => {
    const file = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': value,
      },
    })

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects invalid statistic category identifiers', async () => {
    const file = createStatisticsFile(TEST_UUID, {
      'invalid category': {
        'minecraft:stone': 10,
      },
    })

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects invalid statistic identifiers', async () => {
    const file = createStatisticsFile(TEST_UUID, {
      'minecraft:mined': {
        'invalid statistic': 10,
      },
    })

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects invalid player UUID filenames', async () => {
    const file = createTestFile(
      'not-a-uuid.json',
      'stats/not-a-uuid.json',
      JSON.stringify({
        stats: {},
      }),
    )

    const result = await validateStatisticsDirectory([file])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('player UUID')
  })

  it('skips malformed JSON while retaining valid player files', async () => {
    const validFile = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': 1200,
      },
    })

    const malformedFile = createTestFile(
      `${SECOND_UUID}.json`,
      `stats/${SECOND_UUID}.json`,
      '{"DataVersion":4189,"stats":',
    )

    const result = await validateStatisticsDirectory([
      validFile,
      malformedFile,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([validFile])
    expect(result.warning).toContain('invalid JSON')
  })

  it('ignores unrelated files and nested directories', async () => {
    const validFile = createStatisticsFile(TEST_UUID, {
      'minecraft:custom': {
        'minecraft:play_time': 1200,
      },
    })

    const unrelatedFile = createTestFile(
      'readme.txt',
      'stats/readme.txt',
      'Not a Minecraft statistics file',
    )

    const nestedFile = createTestFile(
      'backup.json',
      'stats/backup/backup.json',
      JSON.stringify({ stats: {} }),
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
