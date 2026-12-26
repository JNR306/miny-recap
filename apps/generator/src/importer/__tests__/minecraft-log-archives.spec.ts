// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  compareLogFiles,
  compareLogSources,
  isSupportedLogArchive,
  isSupportedLogArchivePath,
} from '../minecraft-log-parser'
import { validateLogsDirectory } from '../minecraft-validation'

function logFile(name: string): File {
  return new File([], name, { lastModified: 0 })
}

function createRelativeFile(name: string): File {
  const file = logFile(name)

  Object.defineProperty(file, 'webkitRelativePath', {
    value: `logs/${name}`,
  })

  return file
}

async function createGzipLogFile(
  name: string,
  content: string,
): Promise<File> {
  const compressedStream = new Blob([content])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))

  const compressedBlob = await new Response(compressedStream).blob()
  const file = new File([compressedBlob], name, { lastModified: 0 })

  Object.defineProperty(file, 'webkitRelativePath', {
    value: `logs/${name}`,
  })

  return file
}

describe('supported Minecraft log archive names', () => {
  it.each([
    '2026-12-24-1.log.gz',
    '2026-12-24-2.log.gz',
    '2026-12-24-10.log.gz',
    '2026-01-01-1.log.gz',
    '2024-02-29-1.log.gz',
  ])('accepts %s', (name) => {
    expect(isSupportedLogArchive(logFile(name))).toBe(true)
  })

  it.each([
    'latest.log',
    'latest.log.gz',
    'latest.json',
    'latest.jsonl',
    'latest.jsonl.gz',
    'debug.log',
    'debug.log.gz',
    'debug-1.log.gz',
    'server.log',
    'server.log.gz',
    'proxy.log',
    '2026-12-24-1.log',
    '2026-12-24-1.json',
    '2026-12-24-1.json.gz',
    '2026-12-24-1.jsonl',
    '2026-12-24-1.jsonl.gz',
    '2026-12-24.log.gz',
    '2026-12-24-1.log.gz.bak',
    '2026-12-24-0.log.gz',
    '2026-12-24-x.log.gz',
    '2026-13-24-1.log.gz',
    '2026-02-30-1.log.gz',
    '2026-02-29-1.log.gz',
    '2026-12-24-1.LOG.GZ',
    '2026_12_24_1.log.gz',
    '24-12-2026-1.log.gz',
  ])('rejects %s', (name) => {
    expect(isSupportedLogArchive(logFile(name))).toBe(false)
  })

  it('accepts an archive inside the logs folder', () => {
    expect(
      isSupportedLogArchivePath(
        'logs/2026-12-24-1.log.gz',
      ),
    ).toBe(true)
  })

  it('rejects unsupported paths even if their names contain a date', () => {
    expect(
      isSupportedLogArchivePath('logs/latest.log'),
    ).toBe(false)

    expect(
      isSupportedLogArchivePath('logs/debug-1.log.gz'),
    ).toBe(false)

    expect(
      isSupportedLogArchivePath('logs/2026-12-24-1.json.gz'),
    ).toBe(false)
  })
})

describe('Minecraft archive ordering', () => {
  it('sorts archives by date first', () => {
    const files = [
      logFile('2026-12-24-1.log.gz'),
      logFile('2026-12-22-1.log.gz'),
      logFile('2026-12-23-1.log.gz'),
    ]

    expect(
      files.sort(compareLogFiles).map((file) => file.name),
    ).toEqual([
      '2026-12-22-1.log.gz',
      '2026-12-23-1.log.gz',
      '2026-12-24-1.log.gz',
    ])
  })

  it('sorts archive suffixes numerically rather than alphabetically', () => {
    const files = [
      logFile('2026-12-24-10.log.gz'),
      logFile('2026-12-24-2.log.gz'),
      logFile('2026-12-24-1.log.gz'),
      logFile('2026-12-24-11.log.gz'),
    ]

    expect(
      files.sort(compareLogFiles).map((file) => file.name),
    ).toEqual([
      '2026-12-24-1.log.gz',
      '2026-12-24-2.log.gz',
      '2026-12-24-10.log.gz',
      '2026-12-24-11.log.gz',
    ])
  })

  it('sorts archives across multiple dates and suffixes', () => {
    const files = [
      logFile('2026-12-24-10.log.gz'),
      logFile('2026-12-23-2.log.gz'),
      logFile('2026-12-24-2.log.gz'),
      logFile('2026-12-22-1.log.gz'),
      logFile('2026-12-23-10.log.gz'),
    ]

    expect(
      files.sort(compareLogFiles).map((file) => file.name),
    ).toEqual([
      '2026-12-22-1.log.gz',
      '2026-12-23-2.log.gz',
      '2026-12-23-10.log.gz',
      '2026-12-24-2.log.gz',
      '2026-12-24-10.log.gz',
    ])
  })

  it('sorts source metadata by date and numeric suffix', () => {
    const files = [
      {
        name: '2026-12-24-10.log.gz',
        path: 'logs/2026-12-24-10.log.gz',
        lastModified: 1,
      },
      {
        name: '2026-12-24-2.log.gz',
        path: 'logs/2026-12-24-2.log.gz',
        lastModified: 2,
      },
      {
        name: '2026-12-23-1.log.gz',
        path: 'logs/2026-12-23-1.log.gz',
        lastModified: 3,
      },
    ]

    expect(
      files.sort(compareLogSources).map((file) => file.name),
    ).toEqual([
      '2026-12-23-1.log.gz',
      '2026-12-24-2.log.gz',
      '2026-12-24-10.log.gz',
    ])
  })

  it('does not use file modification dates for archive ordering', () => {
    const files = [
      {
        name: '2026-12-24-2.log.gz',
        path: 'logs/2026-12-24-2.log.gz',
        lastModified: 1,
      },
      {
        name: '2026-12-24-1.log.gz',
        path: 'logs/2026-12-24-1.log.gz',
        lastModified: 9999999999999,
      },
    ]

    expect(
      files.sort(compareLogSources).map((file) => file.name),
    ).toEqual([
      '2026-12-24-1.log.gz',
      '2026-12-24-2.log.gz',
    ])
  })

  it('filters unsupported files before sorting archives', () => {
    const files = [
      createRelativeFile('latest.log'),
      createRelativeFile('2026-12-24-10.log.gz'),
      createRelativeFile('debug-1.log.gz'),
      createRelativeFile('2026-12-23-1.log.gz'),
      createRelativeFile('server.log'),
      createRelativeFile('2026-12-24-2.log.gz'),
    ]

    const archives = files
      .filter(isSupportedLogArchive)
      .sort(compareLogFiles)

    expect(archives.map((file) => file.name)).toEqual([
      '2026-12-23-1.log.gz',
      '2026-12-24-2.log.gz',
      '2026-12-24-10.log.gz',
    ])
  })
})

describe('log folder validation', () => {
  it('accepts only supported compressed archives and ignores other logs', async () => {
    const archive = await createGzipLogFile(
      '2026-12-24-1.log.gz',
      [
        '[12:00:00] [Server thread/INFO]: Steve joined the game',
        '[12:30:00] [Server thread/INFO]: Steve left the game',
      ].join('\n'),
    )

    const latest = createRelativeFile('latest.log')
    const debug = createRelativeFile('debug.log')
    const plainArchive = createRelativeFile('2026-12-24-2.log')

    const result = await validateLogsDirectory([
      latest,
      archive,
      debug,
      plainArchive,
    ])

    expect(result.error).toBeUndefined()
    expect(result.files).toEqual([archive])
    expect(result.summary).toContain('1 log archive')
    expect(result.summary).toContain('1 matched session')
  })

  it('rejects a folder containing no supported archives', async () => {
    const result = await validateLogsDirectory([
      createRelativeFile('latest.log'),
      createRelativeFile('debug.log'),
      createRelativeFile('server.log'),
      createRelativeFile('2026-12-24-1.log'),
    ])

    expect(result.files).toHaveLength(0)
    expect(result.error).toContain('YYYY-MM-DD-N.log.gz')
  })
})
