import { describe, expect, it } from 'vitest'
import { validateAdvancementsDirectory } from '../minecraft-validation'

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

function createAdvancementFile(
  uuid: string,
  advancements: Record<string, unknown>,
  dataVersion = 4189,
): File {
  return createTestFile(
    `${uuid}.json`,
    `advancements/${uuid}.json`,
    JSON.stringify({
      DataVersion: dataVersion,
      ...advancements,
    }),
  )
}

describe('Minecraft Java Edition advancements', () => {
  it('accepts a complete standard player advancement file', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          'minecraft:crafting_table': '2026-12-20 12:30:00 +0100',
        },
        done: true,
      },
      'minecraft:story/mine_stone': {
        criteria: {
          'minecraft:stone': '2026-12-20 12:35:00 +0100',
        },
        done: true,
      },
      'minecraft:story/upgrade_tools': {
        criteria: {
          stone_pickaxe: '2026-12-20 12:40:00 +0100',
        },
        done: false,
      },
      'minecraft:adventure/kill_a_mob': {
        criteria: {
          'minecraft:zombie': '2026-12-20 12:45:00 +0100',
        },
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.summary).toContain('2 completed advancements')
    expect(result.summary).toContain('0 recipe entries')
  })

  it('counts completed advancements separately from incomplete ones', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: '2026-12-20 12:30:00 +0100',
        },
        done: true,
      },
      'minecraft:story/mine_stone': {
        criteria: {
          mine_stone: '2026-12-20 12:35:00 +0100',
        },
        done: true,
      },
      'minecraft:story/upgrade_tools': {
        criteria: {},
        done: false,
      },
      'minecraft:adventure/kill_a_mob': {
        criteria: {},
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('2 completed advancements')
  })

  it('counts recipe entries separately from advancements', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: '2026-12-20 12:30:00 +0100',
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
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toHaveLength(1)
    expect(result.summary).toContain('1 completed advancements')
    expect(result.summary).toContain('2 recipe entries (1 unlocked)')
  })

  it('accepts incomplete advancements with partially completed criteria', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:adventure/adventuring_time': {
        criteria: {
          plains: '2026-12-20 12:30:00 +0100',
          forest: '2026-12-20 12:35:00 +0100',
        },
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
  })

  it('accepts advancements with multiple criteria', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:adventure/balanced_diet': {
        criteria: {
          apple: '2026-12-20 12:30:00 +0100',
          bread: '2026-12-20 12:31:00 +0100',
          cooked_beef: '2026-12-20 12:32:00 +0100',
        },
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
  })

  it('accepts null criterion timestamps', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: null,
        },
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
  })

  it('accepts explicit ISO-8601 criterion timestamps', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: '2026-12-20T12:30:00.000Z',
        },
        done: true,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
  })

  it('accepts an advancement file containing only DataVersion', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        DataVersion: 4189,
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
    expect(result.warning).toContain(
      'No completed advancements or recipe unlocks',
    )
  })

  it('accepts an advancement file without DataVersion', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        'minecraft:story/root': {
          criteria: {},
          done: false,
        },
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([file])
  })

  it('does not count DataVersion as an advancement', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: '2026-12-20 12:30:00 +0100',
        },
        done: true,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.error).toBeUndefined()
    expect(result.summary).toContain('1 completed advancements')
  })

  it('rejects advancement progress without a criteria object', async () => {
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
  })

  it('rejects null criteria', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: null,
        done: true,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects a missing done field', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      JSON.stringify({
        'minecraft:story/root': {
          criteria: {},
        },
      }),
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects a non-boolean done field', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {},
        done: 'true',
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it.each([
    '2026-02-29 12:30:00 +0100',
    '2026-13-20 12:30:00 +0100',
    '2026-12-20 25:30:00 +0100',
    '2026-12-20 12:30:00',
    'not-a-date',
    '',
  ])('rejects an invalid criterion timestamp: %s', async (timestamp) => {
    const file = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: timestamp,
        },
        done: true,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects an invalid advancement identifier', async () => {
    const file = createAdvancementFile(TEST_UUID, {
      'invalid advancement id': {
        criteria: {},
        done: false,
      },
    })

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects an invalid DataVersion', async () => {
    const file = createAdvancementFile(
      TEST_UUID,
      {
        'minecraft:story/root': {
          criteria: {},
          done: false,
        },
      },
      -1,
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('rejects malformed JSON', async () => {
    const file = createTestFile(
      `${TEST_UUID}.json`,
      `advancements/${TEST_UUID}.json`,
      '{"DataVersion":4189,"minecraft:story/root":',
    )

    const result = await validateAdvancementsDirectory([file])

    expect(result.files).toHaveLength(0)
  })

  it('accepts multiple player advancement files', async () => {
    const first = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {
          crafting_table: '2026-12-20 12:30:00 +0100',
        },
        done: true,
      },
    })

    const second = createAdvancementFile(SECOND_UUID, {
      'minecraft:story/mine_stone': {
        criteria: {
          mine_stone: '2026-12-20 12:35:00 +0100',
        },
        done: true,
      },
    })

    const result = await validateAdvancementsDirectory([first, second])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([first, second])
    expect(result.summary).toContain('2 completed advancements')
  })

  it('skips invalid files while retaining valid player files', async () => {
    const validFile = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {},
        done: true,
      },
    })

    const invalidFile = createTestFile(
      `${SECOND_UUID}.json`,
      `advancements/${SECOND_UUID}.json`,
      '{"DataVersion":4189,"minecraft:story/root":',
    )

    const result = await validateAdvancementsDirectory([
      validFile,
      invalidFile,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([validFile])
    expect(result.warning).toContain('invalid JSON')
  })

  it('ignores unrelated files and nested directories', async () => {
    const validFile = createAdvancementFile(TEST_UUID, {
      'minecraft:story/root': {
        criteria: {},
        done: true,
      },
    })

    const unrelatedFile = createTestFile(
      'readme.txt',
      'advancements/readme.txt',
      'Not a Minecraft advancement file',
    )

    const nestedFile = createTestFile(
      'backup.json',
      'advancements/backup/backup.json',
      JSON.stringify({
        'minecraft:story/root': {
          criteria: {},
          done: false,
        },
      }),
    )

    const result = await validateAdvancementsDirectory([
      validFile,
      unrelatedFile,
      nestedFile,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([validFile])
  })
})
