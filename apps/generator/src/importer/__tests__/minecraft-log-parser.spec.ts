// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { processMinecraftLogFile } from '../minecraft-log-parser'

type ParsedEvent = {
  player: string | null
  eventType: 'join' | 'leave'
  timestamp: number | null
  timestampEstimated: boolean
}

const ARCHIVE_NAME = '2026-12-24-1.log.gz'

async function parseEvents(
  content: string,
  name = ARCHIVE_NAME,
): Promise<ParsedEvent[]> {
  const events: ParsedEvent[] = []

  await processMinecraftLogFile(
    new Blob([content]),
    {
      name,
      path: `logs/${name}`,
      lastModified: Date.parse('2030-01-01T00:00:00.000Z'),
    },
    false,
    (line) => {
      if (!line.eventType) return

      events.push({
        player: line.player,
        eventType: line.eventType,
        timestamp: line.timestamp,
        timestampEstimated: line.timestampEstimated,
      })
    },
  )

  return events
}

async function expectJoinLeave(
  content: string,
  player: string,
  joinedAt: number,
  leftAt: number,
  timestampEstimated: boolean,
): Promise<void> {
  const events = await parseEvents(content)

  expect(events).toEqual([
    {
      player,
      eventType: 'join',
      timestamp: joinedAt,
      timestampEstimated,
    },
    {
      player,
      eventType: 'leave',
      timestamp: leftAt,
      timestampEstimated,
    },
  ])
}

describe('Minecraft text log formats', () => {
  it('parses standard Vanilla, Spigot and Paper log lines', async () => {
    await expectJoinLeave(
      [
        '[12:34:56] [Server thread/INFO]: Steve joined the game',
        '[12:58:10] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56),
      Date.UTC(2026, 11, 24, 12, 58, 10),
      true,
    )
  })

  it('parses Paper console lines without a thread name', async () => {
    await expectJoinLeave(
      [
        '[12:34:56 INFO]: Steve joined the game',
        '[12:58:10 INFO]: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56),
      Date.UTC(2026, 11, 24, 12, 58, 10),
      true,
    )
  })

  it('parses Paper messages with an additional message prefix', async () => {
    await expectJoinLeave(
      [
        '[12:34:56] [Server thread/INFO]: System chat: Steve joined the game',
        '[12:58:10] [Server thread/INFO]: System chat: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56),
      Date.UTC(2026, 11, 24, 12, 58, 10),
      true,
    )
  })

  it('parses Forge and NeoForge full-date log lines', async () => {
    await expectJoinLeave(
      [
        '[08Feb2026 00:01:37.795] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: Steve joined the game',
        '[08Feb2026 00:12:10.123] [Server thread/INFO] [net.minecraft.server.MinecraftServer/]: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 1, 8, 0, 1, 37, 795),
      Date.UTC(2026, 1, 8, 0, 12, 10, 123),
      true,
    )
  })

  it('parses full-date ISO text timestamps with milliseconds', async () => {
    await expectJoinLeave(
      [
        '[2026-12-24 12:34:56.789] [Server thread/INFO]: Steve joined the game',
        '[2026-12-24 12:58:10.123] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56, 789),
      Date.UTC(2026, 11, 24, 12, 58, 10, 123),
      true,
    )
  })

  it('parses custom Log4j ISO8601 output with logger names', async () => {
    await expectJoinLeave(
      [
        '2026-12-24 12:34:56,789 INFO  [Server thread] net.minecraft.server.MinecraftServer - Steve joined the game',
        '2026-12-24 12:58:10,123 INFO  [Server thread] net.minecraft.server.MinecraftServer - Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56, 789),
      Date.UTC(2026, 11, 24, 12, 58, 10, 123),
      true,
    )
  })

  it('parses a renamed-player join message', async () => {
    await expectJoinLeave(
      [
        '[12:34:56] [Server thread/INFO]: Steve (formerly known as Steve123) joined the game',
        '[12:58:10] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
      'Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56),
      Date.UTC(2026, 11, 24, 12, 58, 10),
      true,
    )
  })

  it('parses Floodgate usernames with the default dot prefix', async () => {
    await expectJoinLeave(
      [
        '[12:34:56] [Server thread/INFO]: .Steve joined the game',
        '[12:58:10] [Server thread/INFO]: .Steve left the game',
      ].join('\n'),
      '.Steve',
      Date.UTC(2026, 11, 24, 12, 34, 56),
      Date.UTC(2026, 11, 24, 12, 58, 10),
      true,
    )
  })

  it('uses the archive filename date instead of the file modification date', async () => {
    const events = await parseEvents(
      [
        '[12:34:56] [Server thread/INFO]: Steve joined the game',
        '[12:58:10] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
      '2026-12-24-2.log.gz',
    )

    expect(events[0]?.timestamp).toBe(
      Date.UTC(2026, 11, 24, 12, 34, 56),
    )
  })

  it('does not invent a date from file modification metadata', async () => {
    const events = await parseEvents(
      '[12:34:56] [Server thread/INFO]: Steve joined the game',
      'archive.log.gz',
    )

    expect(events).toEqual([
      {
        player: 'Steve',
        eventType: 'join',
        timestamp: null,
        timestampEstimated: false,
      },
    ])
  })
})

describe('Minecraft JSON log formats', () => {
  it('parses ECS JSON with @timestamp and message', async () => {
    await expectJoinLeave(
      [
        JSON.stringify({
          '@timestamp': '2026-12-24T12:34:56.789Z',
          'log.level': 'INFO',
          message: 'Steve joined the game',
          'process.thread.name': 'Server thread',
          'log.logger': 'net.minecraft.server.MinecraftServer',
        }),
        JSON.stringify({
          '@timestamp': '2026-12-24T12:58:10.123Z',
          'log.level': 'INFO',
          message: 'Steve left the game',
          'process.thread.name': 'Server thread',
          'log.logger': 'net.minecraft.server.MinecraftServer',
        }),
      ].join('\n'),
      'Steve',
      Date.parse('2026-12-24T12:34:56.789Z'),
      Date.parse('2026-12-24T12:58:10.123Z'),
      false,
    )
  })

  it('parses Docker JSON wrappers using time and log', async () => {
    await expectJoinLeave(
      [
        JSON.stringify({
          log: '[12:34:56] [Server thread/INFO]: Steve joined the game\n',
          stream: 'stdout',
          time: '2026-12-24T12:34:56.789Z',
        }),
        JSON.stringify({
          log: '[12:58:10] [Server thread/INFO]: Steve left the game\n',
          stream: 'stdout',
          time: '2026-12-24T12:58:10.123Z',
        }),
      ].join('\n'),
      'Steve',
      Date.parse('2026-12-24T12:34:56.789Z'),
      Date.parse('2026-12-24T12:58:10.123Z'),
      false,
    )
  })

  it('parses Log4j JSON instant timestamps and nested messages', async () => {
    const joinedAt = Date.parse('2026-12-24T12:34:56.789Z')
    const leftAt = Date.parse('2026-12-24T12:58:10.123Z')

    await expectJoinLeave(
      [
        JSON.stringify({
          instant: {
            epochSecond: Math.floor(joinedAt / 1000),
            nanoOfSecond: 789_000_000,
          },
          level: 'INFO',
          message: {
            formattedMessage: 'Steve joined the game',
          },
        }),
        JSON.stringify({
          instant: {
            epochSecond: Math.floor(leftAt / 1000),
            nanoOfSecond: 123_000_000,
          },
          level: 'INFO',
          message: {
            formattedMessage: 'Steve left the game',
          },
        }),
      ].join('\n'),
      'Steve',
      joinedAt,
      leftAt,
      false,
    )
  })

  it('parses JSON messages with a plain message field', async () => {
    await expectJoinLeave(
      [
        JSON.stringify({
          time: '2026-12-24T12:34:56.000Z',
          message: 'Steve joined the game',
        }),
        JSON.stringify({
          time: '2026-12-24T12:58:10.000Z',
          message: 'Steve left the game',
        }),
      ].join('\n'),
      'Steve',
      Date.parse('2026-12-24T12:34:56.000Z'),
      Date.parse('2026-12-24T12:58:10.000Z'),
      false,
    )
  })

  it('interprets zone-less JSON date-times as estimated UTC', async () => {
    const events = await parseEvents(
      [
        JSON.stringify({
          time: '2026-12-24T12:34:56.789',
          message: 'Steve joined the game',
        }),
        JSON.stringify({
          time: '2026-12-24T12:58:10.123',
          message: 'Steve left the game',
        }),
      ].join('\n'),
    )

    expect(events).toEqual([
      {
        player: 'Steve',
        eventType: 'join',
        timestamp: Date.UTC(2026, 11, 24, 12, 34, 56, 789),
        timestampEstimated: true,
      },
      {
        player: 'Steve',
        eventType: 'leave',
        timestamp: Date.UTC(2026, 11, 24, 12, 58, 10, 123),
        timestampEstimated: true,
      },
    ])
  })
})

describe('session event recognition', () => {
  it('recognizes only actual joined and left game messages', async () => {
    const content = [
      '[12:00:00] [Server thread/INFO]: Steve joined the game',
      '[12:00:01] [Server thread/INFO]: Steve lost connection: Timed out',
      '[12:00:02] [Server thread/INFO]: Steve[/127.0.0.1:12345] logged in with entity id 3 at ([world] 0, 64, 0)',
      '[12:00:03] [Netty Worker/INFO]: [connected player] Steve has disconnected',
      '[12:00:04] [Server thread/INFO]: Steve left the game',
    ].join('\n')

    const events = await parseEvents(content)

    expect(events.map((event) => event.eventType)).toEqual([
      'join',
      'leave',
    ])
  })

  it('does not treat unrelated messages as session events', async () => {
    const content = [
      '[12:00:00] [User Authenticator #1/INFO]: UUID of player Steve is a1b2c3d4-e5f6-7890-1234-567890abcdef',
      '[12:00:01] [Server thread/INFO]: Steve lost connection: Disconnected',
      '[12:00:02] [Server thread/INFO]: Steve[/127.0.0.1:12345] logged in with entity id 3 at ([world] 0, 64, 0)',
      '[12:00:03] [Server thread/INFO]: Server shutdown requested',
    ].join('\n')

    const events = await parseEvents(content)

    expect(events).toEqual([])
  })
})
