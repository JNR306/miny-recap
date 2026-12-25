import type { StoredPlayerPageData } from '../../schemas/src/pages'

export interface PlayerStoryBlock {
  name: string
  count: number
}

export type PlayerStorySlide =
  | {
      type: 'welcome'
      quote: string
    }
  | {
      type: 'top-5-blocks'
      blocks: PlayerStoryBlock[]
    }
  | {
      type: 'longest-session'
      durationMs: number | null
      joinedAt: number | null
    }
  | {
      type: 'advancements'
      completed: number
    }

export interface PlayerStoryPayload {
  format: 'miny-recap-story'
  version: 1
  player: {
    uuid: string | null
    name: string | null
  }
  slides: [
    Extract<PlayerStorySlide, { type: 'welcome' }>,
    Extract<PlayerStorySlide, { type: 'top-5-blocks' }>,
    Extract<PlayerStorySlide, { type: 'longest-session' }>,
    Extract<PlayerStorySlide, { type: 'advancements' }>,
  ]
}

const WELCOME_QUOTES = [
  'Your pickaxe has seen things.',
  'You definitely said “just one more minute”.',
  'Some people touch grass. You removed it one block at a time.',
  'The world did not build itself. And apparently, neither did you stop.',
] as const

type PageType = StoredPlayerPageData['pageType']
type PageOf<K extends PageType> = Extract<StoredPlayerPageData, { pageType: K }>

function getPage<K extends PageType>(pages: StoredPlayerPageData[], type: K): PageOf<K> {
  const page = pages.find((candidate) => candidate.pageType === type)

  if (!page) {
    throw new Error(`The required ${type} page is missing from this player recap.`)
  }

  return page as PageOf<K>
}

function validatePlayerPages(pages: StoredPlayerPageData[]) {
  const requiredTypes: PageType[] = [
    'player-overview',
    'player-statistics',
    'player-activity',
    'player-achievements',
  ]

  if (pages.length !== requiredTypes.length) {
    throw new Error(`A player recap must contain exactly ${requiredTypes.length} source pages.`)
  }

  const foundTypes = new Set(pages.map((page) => page.pageType))
  if (foundTypes.size !== requiredTypes.length || requiredTypes.some((type) => !foundTypes.has(type))) {
    throw new Error('The player recap is missing a required source page or contains duplicates.')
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
      throw new Error('The player identity differs between the four source pages.')
    }
  }

  return { overview, statistics, activity, achievements, identity }
}

function hashPlayerUuid(uuid: string): number {
  // FNV-1a: deterministic across browsers and runs, with no external dependency.
  let hash = 0x811c9dc5
  const normalizedUuid = uuid.toLowerCase()

  for (let index = 0; index < normalizedUuid.length; index += 1) {
    hash ^= normalizedUuid.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }

  return hash >>> 0
}

function selectWelcomeQuote(uuid: string | null, fallbackIdentity: string): string {
  const seed = uuid?.trim() || fallbackIdentity
  const index = hashPlayerUuid(seed) % WELCOME_QUOTES.length
  return WELCOME_QUOTES[index]!
}

function isMinedBlocksCategory(category: string): boolean {
  const normalized = category.toLowerCase()
  return normalized === 'mined' || normalized.endsWith(':mined')
}

function getLongestSession(
  sessions: Array<{
    joinedAt: number | null
    leftAt: number | null
    durationMs: number | null
  }>,
): { durationMs: number | null; joinedAt: number | null } {
  let longest: { durationMs: number; joinedAt: number | null } | null = null

  for (const session of sessions) {
    const durationMs = session.durationMs ?? (
      session.joinedAt !== null && session.leftAt !== null
        ? session.leftAt - session.joinedAt
        : null
    )

    if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) continue

    if (!longest || durationMs > longest.durationMs) {
      longest = {
        durationMs,
        joinedAt: session.joinedAt,
      }
    }
  }

  return longest ?? { durationMs: null, joinedAt: null }
}

export function createPlayerStoryPayload(pages: StoredPlayerPageData[]): PlayerStoryPayload {
  const { statistics, activity, achievements, identity } = validatePlayerPages(pages)

  const topBlocks = statistics.data.statistics
    .filter((entry) => isMinedBlocksCategory(entry.category) && entry.value > 0)
    .sort((a, b) => b.value - a.value || a.statistic.localeCompare(b.statistic))
    .slice(0, 5)
    .map((entry) => ({
      name: entry.statistic,
      count: entry.value,
    }))

  const longestSession = getLongestSession(activity.data.sessions)
  const completedAdvancements = achievements.data.completedAdvancementCount

  const uuid = identity.uuid
  const name = identity.name

  return {
    format: 'miny-recap-story',
    version: 1,
    player: {
      uuid,
      name,
    },
    slides: [
      {
        type: 'welcome' as const,
        quote: selectWelcomeQuote(uuid, identity.key),
      },
      {
        type: 'top-5-blocks' as const,
        blocks: topBlocks,
      },
      {
        type: 'longest-session' as const,
        durationMs: longestSession.durationMs,
        joinedAt: longestSession.joinedAt,
      },
      {
        type: 'advancements' as const,
        completed: completedAdvancements,
      },
    ],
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

export async function encodePlayerStory(pages: StoredPlayerPageData[]): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support compressed recap links.')
  }

  const payload = createPlayerStoryPayload(pages)
  const compressedStream = new Blob([JSON.stringify(payload)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const compressed = new Uint8Array(await new Response(compressedStream).arrayBuffer())

  return bytesToBase64Url(compressed)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

function isValidStoryPayload(value: unknown): value is PlayerStoryPayload {
  if (!isRecord(value) || value.format !== 'miny-recap-story' || value.version !== 1) {
    return false
  }

  if (
    !isRecord(value.player) ||
    !isNullableString(value.player.uuid) ||
    !isNullableString(value.player.name) ||
    !Array.isArray(value.slides) ||
    value.slides.length !== 4
  ) {
    return false
  }

  const [welcome, blocks, session, advancements] = value.slides

  if (
    !isRecord(welcome) ||
    welcome.type !== 'welcome' ||
    typeof welcome.quote !== 'string' ||
    !isRecord(blocks) ||
    blocks.type !== 'top-5-blocks' ||
    !Array.isArray(blocks.blocks) ||
    blocks.blocks.length > 5 ||
    !isRecord(session) ||
    session.type !== 'longest-session' ||
    !isNullableNumber(session.durationMs) ||
    !isNullableNumber(session.joinedAt) ||
    !isRecord(advancements) ||
    advancements.type !== 'advancements' ||
    typeof advancements.completed !== 'number' ||
    !Number.isInteger(advancements.completed) ||
    advancements.completed < 0
  ) {
    return false
  }

  return blocks.blocks.every((block) =>
    isRecord(block) &&
    typeof block.name === 'string' &&
    typeof block.count === 'number' &&
    Number.isFinite(block.count) &&
    block.count >= 0,
  )
}

export async function decodePlayerStory(encodedPayload: string): Promise<PlayerStoryPayload> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed recap links.')
  }

  const encoded = encodedPayload.replace(/^#/, '').trim()
  if (!encoded) {
    throw new Error('This recap link does not contain a story payload.')
  }

  let parsed: unknown

  try {
    const compressed = base64UrlToBytes(encoded)
    const buffer = new ArrayBuffer(compressed.byteLength)
    new Uint8Array(buffer).set(compressed)
    const decompressedStream = new Blob([buffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'))
    parsed = JSON.parse(await new Response(decompressedStream).text()) as unknown
  } catch {
    throw new Error('The recap payload could not be decoded. The link may be incomplete or damaged.')
  }

  if (!isValidStoryPayload(parsed)) {
    throw new Error('This recap contains invalid or unsupported story data.')
  }

  return parsed
}

export function createPlayerStoryUrl(encodedPayload: string, viewerBaseUrl: string): string {
  const url = new URL(viewerBaseUrl)
  url.hash = encodedPayload
  return url.toString()
}
