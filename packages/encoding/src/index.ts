import type { StoredPlayerPageData } from '../../schemas/src/pages'

export type CompactStatistic = [categoryIndex: number, statisticIndex: number, value: number]
export type CompactSession = [
  joinedAt: number | null,
  leftAt: number | null,
  durationMs: number | null,
  isOpen: 0 | 1,
]
export type CompactLogEvent = [timestampDelta: number | null, isLeave: 0 | 1]

/**
 * The recap URL contains only the fields needed to render the four pages.
 * Record IDs, import IDs, UUID repetitions, log source paths and raw log lines
 * stay in IndexedDB and are deliberately excluded from the shareable payload.
 */
export interface PlayerRecapPayload {
  f: 'mr'
  v: 2
  g: number
  p: [key: string, uuid: string | null, name: string | null]
  o: [lastActivityAt: number | null]
  s: {
    c: string[]
    n: string[]
    e: CompactStatistic[]
    m: number
    t: number | null
  }
  a: {
    t: number
    v: number | null
    l: number | null
    u: number
    s: CompactSession[]
    e: CompactLogEvent[]
  }
  h: {
    t: number
    c: string[]
    i: string[]
    r: string[]
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length))
    binary += String.fromCharCode(...chunk)
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

function getPage<K extends StoredPlayerPageData['pageType']>(
  pages: StoredPlayerPageData[],
  pageType: K,
): Extract<StoredPlayerPageData, { pageType: K }> {
  const page = pages.find((candidate) => candidate.pageType === pageType)

  if (!page) {
    throw new Error(`The required ${pageType} page is missing from this recap.`)
  }

  return page as Extract<StoredPlayerPageData, { pageType: K }>
}

function validateAndGetPages(pages: StoredPlayerPageData[]) {
  const requiredTypes = [
    'player-overview',
    'player-statistics',
    'player-activity',
    'player-achievements',
  ] as const

  if (pages.length !== requiredTypes.length) {
    throw new Error(`A recap must contain exactly ${requiredTypes.length} pages.`)
  }

  const pageTypes = new Set(pages.map((page) => page.pageType))

  for (const pageType of requiredTypes) {
    if (!pageTypes.has(pageType)) {
      throw new Error(`The required ${pageType} page is missing from this recap.`)
    }
  }

  if (pageTypes.size !== requiredTypes.length) {
    throw new Error('The recap contains duplicate or unsupported page types.')
  }

  const overview = getPage(pages, 'player-overview')
  const statistics = getPage(pages, 'player-statistics')
  const activity = getPage(pages, 'player-activity')
  const achievements = getPage(pages, 'player-achievements')
  const identity = overview.data.player

  if (!identity || !identity.key) {
    throw new Error('The player identity in the overview page is invalid.')
  }

  for (const page of pages) {
    if (
      page.playerKey !== identity.key ||
      page.playerUuid !== identity.uuid ||
      page.playerName !== identity.name
    ) {
      throw new Error('The player identity differs between the recap pages.')
    }
  }

  return { overview, statistics, activity, achievements, identity }
}

export async function encodePlayerRecap(pages: StoredPlayerPageData[]): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support compressed recap links.')
  }

  const { overview, statistics, activity, achievements, identity } =
    validateAndGetPages(pages)

  const categories = [...new Set(statistics.data.categories)]
  const categoryIndexes = new Map(categories.map((category, index) => [category, index]))

  for (const statistic of statistics.data.statistics) {
    if (!categoryIndexes.has(statistic.category)) {
      categoryIndexes.set(statistic.category, categories.length)
      categories.push(statistic.category)
    }
  }

  const statisticNames = [...new Set(statistics.data.statistics.map((item) => item.statistic))]
  const statisticIndexes = new Map(
    statisticNames.map((statistic, index) => [statistic, index]),
  )

  const compactStatistics: CompactStatistic[] = statistics.data.statistics.map((item) => [
    categoryIndexes.get(item.category)!,
    statisticIndexes.get(item.statistic)!,
    item.value,
  ])

  const compactSessions: CompactSession[] = activity.data.sessions.map((session) => [
    session.joinedAt,
    session.leftAt,
    session.durationMs,
    session.status === 'open' ? 1 : 0,
  ])

  let previousTimestamp: number | null = null
  const compactEvents: CompactLogEvent[] = activity.data.logEvents.map((event) => {
    let timestampDelta: number | null = null

    if (event.timestamp !== null) {
      timestampDelta = previousTimestamp === null
        ? event.timestamp
        : event.timestamp - previousTimestamp
      previousTimestamp = event.timestamp
    }

    return [timestampDelta, event.eventType === 'leave' ? 1 : 0]
  })

  const generatedAt = Math.max(...pages.map((page) => page.generatedAt))

  const payload: PlayerRecapPayload = {
    f: 'mr',
    v: 2,
    g: Number.isFinite(generatedAt) ? generatedAt : Date.now(),
    p: [identity.key, identity.uuid, identity.name],
    o: [overview.data.lastActivityAt],
    s: {
      c: categories,
      n: statisticNames,
      e: compactStatistics,
      m: statistics.data.minedBlocks,
      t: statistics.data.playTimeTicks,
    },
    a: {
      t: activity.data.totalSessionDurationMs,
      v: activity.data.averageSessionDurationMs,
      l: activity.data.longestSessionDurationMs,
      u: activity.data.unmatchedLogoutCount,
      s: compactSessions,
      e: compactEvents,
    },
    h: {
      t: achievements.data.totalAdvancementCount,
      c: achievements.data.completedAdvancements.map((item) => item.advancement),
      i: achievements.data.incompleteAdvancements.map((item) => item.advancement),
      r: achievements.data.unlockedRecipes.map((item) => item.advancement),
    },
  }

  const json = JSON.stringify(payload)
  const compressedStream = new Blob([json])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const compressed = new Uint8Array(await new Response(compressedStream).arrayBuffer())

  return bytesToBase64Url(compressed)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export async function decodePlayerRecap(encodedPayload: string): Promise<PlayerRecapPayload> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed recap links.')
  }

  const encoded = encodedPayload.replace(/^#/, '').trim()
  if (!encoded) {
    throw new Error('This recap link does not contain a data payload.')
  }

  let parsed: unknown

  try {
    const compressed = base64UrlToBytes(encoded)
    const buffer = new ArrayBuffer(compressed.byteLength)
    new Uint8Array(buffer).set(compressed)
    const decompressedStream = new Blob([buffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'))
    const json = await new Response(decompressedStream).text()
    parsed = JSON.parse(json) as unknown
  } catch {
    throw new Error('The recap payload could not be decoded. The link may be incomplete or damaged.')
  }

  if (!isRecord(parsed) || parsed.f !== 'mr' || parsed.v !== 2) {
    throw new Error('This recap uses an unsupported data format or version.')
  }

  const player = parsed.p
  const overview = parsed.o
  const statistics = parsed.s
  const activity = parsed.a
  const achievements = parsed.h

  if (
    typeof parsed.g !== 'number' ||
    !Array.isArray(player) || player.length !== 3 ||
    typeof player[0] !== 'string' ||
    !(typeof player[1] === 'string' || player[1] === null) ||
    !(typeof player[2] === 'string' || player[2] === null) ||
    !Array.isArray(overview) || overview.length !== 1 || !isNullableNumber(overview[0]) ||
    !isRecord(statistics) ||
    !isStringArray(statistics.c) ||
    !isStringArray(statistics.n) ||
    !Array.isArray(statistics.e) ||
    typeof statistics.m !== 'number' ||
    !isNullableNumber(statistics.t) ||
    !isRecord(activity) ||
    typeof activity.t !== 'number' ||
    !isNullableNumber(activity.v) ||
    !isNullableNumber(activity.l) ||
    typeof activity.u !== 'number' ||
    !Array.isArray(activity.s) ||
    !Array.isArray(activity.e) ||
    !isRecord(achievements) ||
    typeof achievements.t !== 'number' ||
    !isStringArray(achievements.c) ||
    !isStringArray(achievements.i) ||
    !isStringArray(achievements.r)
  ) {
    throw new Error('The recap payload has an invalid structure.')
  }

  for (const entry of statistics.e) {
    if (
      !Array.isArray(entry) || entry.length !== 3 ||
      !Number.isInteger(entry[0]) || entry[0] < 0 || entry[0] >= statistics.c.length ||
      !Number.isInteger(entry[1]) || entry[1] < 0 || entry[1] >= statistics.n.length ||
      typeof entry[2] !== 'number' || !Number.isFinite(entry[2])
    ) {
      throw new Error('The recap contains an invalid statistic entry.')
    }
  }

  for (const session of activity.s) {
    if (
      !Array.isArray(session) || session.length !== 4 ||
      !isNullableNumber(session[0]) ||
      !isNullableNumber(session[1]) ||
      !isNullableNumber(session[2]) ||
      (session[3] !== 0 && session[3] !== 1)
    ) {
      throw new Error('The recap contains an invalid session entry.')
    }
  }

  for (const event of activity.e) {
    if (
      !Array.isArray(event) || event.length !== 2 ||
      !isNullableNumber(event[0]) ||
      (event[1] !== 0 && event[1] !== 1)
    ) {
      throw new Error('The recap contains an invalid activity event.')
    }
  }

  return parsed as unknown as PlayerRecapPayload
}

export function createPlayerRecapUrl(encodedPayload: string, viewerBaseUrl: string): string {
  const url = new URL(viewerBaseUrl)
  url.hash = encodedPayload
  return url.toString()
}
