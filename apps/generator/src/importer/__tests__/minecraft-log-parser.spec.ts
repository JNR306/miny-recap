import { describe, expect, it } from 'vitest'
import {
  compareLogSources,
  isLatestLogFile,
  parseMinecraftLogLine,
  processMinecraftLogFile,
} from '../minecraft-log-parser'

describe('Minecraft log parsing', () => {
  it('uses the archive filename date for time-only log entries', async () => {
    const content = [
      '[23:30:00] [Server thread/INFO]: Steve joined the game',
      '[23:45:00] [Server thread/INFO]: Steve left the game',
    ].join('\n')

    const events: Array<{
      player: string
      eventType: 'join' | 'leave'
      timestamp: number | null
    }> = []

    await processMinecraftLogFile(
      new Blob([content]),
      {
        name: '2026-12-24-2.log',
        path: 'logs/2026-12-24-2.log',
        lastModified: Date.parse('2026-12-26T12:00:00.000Z'),
      },
      false,
      (line) => {
        if (!line.player || !line.eventType) return

        events.push({
          player: line.player,
          eventType: line.eventType,
          timestamp: line.timestamp,
        })
      },
    )

    expect(events).toEqual([
      {
        player: 'Steve',
        eventType: 'join',
        timestamp: Date.UTC(2026, 11, 24, 23, 30, 0),
      },
      {
        player: 'Steve',
        eventType: 'leave',
        timestamp: Date.UTC(2026, 11, 24, 23, 45, 0),
      },
    ])
  })

  it('uses explicit @timestamp values from JSON log entries', async () => {
    const content = [
      JSON.stringify({
        '@timestamp': '2026-12-24T12:00:00.250Z',
        level: 'INFO',
        message: 'Steve joined the game',
      }),
      JSON.stringify({
        '@timestamp': '2026-12-24T12:30:00.500Z',
        level: 'INFO',
        message: 'Steve left the game',
      }),
    ].join('\n')

    const events: Array<{
      player: string
      eventType: 'join' | 'leave'
      timestamp: number | null
      timestampEstimated: boolean
    }> = []

    await processMinecraftLogFile(
      new Blob([content]),
      {
        name: '2026-12-24-1.jsonl',
        path: 'logs/2026-12-24-1.jsonl',
        lastModified: 0,
      },
      false,
      (line) => {
        if (!line.player || !line.eventType) return

        events.push({
          player: line.player,
          eventType: line.eventType,
          timestamp: line.timestamp,
          timestampEstimated: line.timestampEstimated,
        })
      },
    )

    expect(events).toEqual([
      {
        player: 'Steve',
        eventType: 'join',
        timestamp: Date.parse('2026-12-24T12:00:00.250Z'),
        timestampEstimated: false,
      },
      {
        player: 'Steve',
        eventType: 'leave',
        timestamp: Date.parse('2026-12-24T12:30:00.500Z'),
        timestampEstimated: false,
      },
    ])
  })

  it('recognizes only actual player join and leave messages', () => {
    const join = parseMinecraftLogLine(
      '[12:00:00] [Server thread/INFO]: Steve joined the game',
    )

    const leave = parseMinecraftLogLine(
      '[12:30:00] [Server thread/INFO]: Steve left the game',
    )

    const ignoredMessages = [
      '[Server thread/INFO]: Steve[/127.0.0.1:12345] logged in with entity id 3 at ([world] 0, 64, 0)',
      '[Server thread/INFO]: Steve lost connection: Timed out',
      '[connected player] Steve (/127.0.0.1:12345) has disconnected',
      '[Steve] <-> InitialHandler has disconnected',
    ]

    expect(join.player).toBe('Steve')
    expect(join.eventType).toBe('join')

    expect(leave.player).toBe('Steve')
    expect(leave.eventType).toBe('leave')

    for (const message of ignoredMessages) {
      expect(parseMinecraftLogLine(message).eventType).toBeNull()
    }
  })

  it('does not count transport messages as additional session events', async () => {
    const content = [
      '[12:00:00] [Server thread/INFO]: Steve joined the game',
      '[12:00:01] [Server thread/INFO]: Steve lost connection: Timed out',
      '[12:00:02] [Server thread/INFO]: Steve[/127.0.0.1:12345] logged in with entity id 3 at ([world] 0, 64, 0)',
      '[12:00:03] [Server thread/INFO]: Steve left the game',
    ].join('\n')

    const events: Array<'join' | 'leave'> = []

    await processMinecraftLogFile(
      new Blob([content]),
      {
        name: '2026-12-24-1.log',
        path: 'logs/2026-12-24-1.log',
        lastModified: 0,
      },
      false,
      (line) => {
        if (line.eventType) {
          events.push(line.eventType)
        }
      },
    )

    expect(events).toEqual(['join', 'leave'])
  })

  it('identifies latest.log as a live log rather than an archive', () => {
    expect(isLatestLogFile(new File([], 'latest.log'))).toBe(true)
    expect(isLatestLogFile(new File([], '2026-12-24-2.log'))).toBe(false)
  })

  it('sorts dated archives by date and numeric suffix', () => {
    const files = [
      {
        name: '2026-12-24-10.jsonl.gz',
        path: 'logs/2026-12-24-10.jsonl.gz',
        lastModified: 3,
      },
      {
        name: '2026-12-24-2.jsonl.gz',
        path: 'logs/2026-12-24-2.jsonl.gz',
        lastModified: 2,
      },
      {
        name: '2026-12-23-1.jsonl.gz',
        path: 'logs/2026-12-23-1.jsonl.gz',
        lastModified: 1,
      },
    ]

    expect(
      files.sort(compareLogSources).map((file) => file.name),
    ).toEqual([
      '2026-12-23-1.jsonl.gz',
      '2026-12-24-2.jsonl.gz',
      '2026-12-24-10.jsonl.gz',
    ])
  })

  it('does not invent a date when neither the log nor its filename provides one', async () => {
    let timestamp: number | null | undefined

    const analysis = await processMinecraftLogFile(
      new Blob([
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
      ]),
      {
        name: 'archive.log',
        path: 'logs/archive.log',
        lastModified: Date.parse('2026-12-24T12:00:00.000Z'),
      },
      false,
      (line) => {
        if (line.eventType) {
          timestamp = line.timestamp
        }
      },
    )

    expect(analysis.recognizedEntries).toBe(1)
    expect(timestamp).toBeNull()
  })
})
