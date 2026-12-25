import type {
  PlayerPageDataByType,
  PlayerPageIdentity,
  PlayerPageType,
  StoredPlayerPageData,
} from '../../schemas/src/pages'

export type PlayerRecapPage = {
  [K in PlayerPageType]: {
    type: K
    schemaVersion: number
    data: PlayerPageDataByType[K]
  }
}[PlayerPageType]

export interface PlayerRecapPayload {
  format: 'miny-recap'
  version: 1
  generatedAt: number
  player: PlayerPageIdentity
  pages: PlayerRecapPage[]
}

const PAGE_ORDER: PlayerPageType[] = [
  'player-overview',
  'player-statistics',
  'player-activity',
  'player-achievements',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

function getPlayerIdentity(pages: StoredPlayerPageData[]): PlayerPageIdentity {
  const overview = pages.find((page) => page.pageType === 'player-overview')

  if (!overview) {
    throw new Error('The player overview page is missing from this recap.')
  }

  const identity = overview.data.player

  if (!identity || typeof identity.key !== 'string' || !identity.key) {
    throw new Error('The player identity in the overview page is invalid.')
  }

  return identity
}

function validateStoredPages(pages: StoredPlayerPageData[]): void {
  if (pages.length !== PAGE_ORDER.length) {
    throw new Error(
      `A recap must contain all ${PAGE_ORDER.length} player pages. Found ${pages.length}.`,
    )
  }

  const playerKey = pages[0]?.playerKey
  const pageTypes = new Set<PlayerPageType>()

  for (const page of pages) {
    if (page.playerKey !== playerKey) {
      throw new Error('The recap contains page data from more than one player.')
    }

    if (!PAGE_ORDER.includes(page.pageType)) {
      throw new Error(`Unsupported player page type: ${page.pageType}.`)
    }

    if (pageTypes.has(page.pageType)) {
      throw new Error(`The recap contains a duplicate ${page.pageType} page.`)
    }

    pageTypes.add(page.pageType)
  }

  for (const pageType of PAGE_ORDER) {
    if (!pageTypes.has(pageType)) {
      throw new Error(`The required ${pageType} page is missing from this recap.`)
    }
  }

  const identity = getPlayerIdentity(pages)

  for (const page of pages) {
    if (
      page.playerUuid !== identity.uuid ||
      page.playerName !== identity.name ||
      page.playerKey !== identity.key
    ) {
      throw new Error('The player identity differs between the recap pages.')
    }
  }
}

export async function encodePlayerRecap(
  storedPages: StoredPlayerPageData[],
): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support compressed recap links. Please use a current version of Chrome, Firefox, Safari, or Edge.',
    )
  }

  validateStoredPages(storedPages)

  const identity = getPlayerIdentity(storedPages)
  const orderedPages = [...storedPages].sort(
    (a, b) => PAGE_ORDER.indexOf(a.pageType) - PAGE_ORDER.indexOf(b.pageType),
  )

  const payload: PlayerRecapPayload = {
    format: 'miny-recap',
    version: 1,
    generatedAt: Math.max(...orderedPages.map((page) => page.generatedAt)),
    player: identity,
    pages: orderedPages.map((page) => ({
      type: page.pageType,
      schemaVersion: page.schemaVersion,
      data: page.data,
    })) as PlayerRecapPage[],
  }

  const json = JSON.stringify(payload)
  const compressedStream = new Blob([json])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const compressed = new Uint8Array(await new Response(compressedStream).arrayBuffer())

  return bytesToBase64Url(compressed)
}

export async function decodePlayerRecap(encodedPayload: string): Promise<PlayerRecapPayload> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed recap links.')
  }

  const encoded = encodedPayload.replace(/^#/, '').trim()
  if (!encoded) {
    throw new Error('This recap link does not contain a data payload.')
  }

  let json: string

  try {
    const bytes = base64UrlToBytes(encoded)
    const buffer = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(buffer).set(bytes)
    const decompressedStream = new Blob([buffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'))

    json = await new Response(decompressedStream).text()
  } catch {
    throw new Error('The recap payload could not be decoded. The link may be incomplete or damaged.')
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('The recap payload does not contain valid data.')
  }

  if (!isRecord(parsed) || parsed.format !== 'miny-recap' || parsed.version !== 1) {
    throw new Error('This recap uses an unsupported data format or version.')
  }

  if (
    !isRecord(parsed.player) ||
    typeof parsed.player.key !== 'string' ||
    !parsed.player.key ||
    !(typeof parsed.player.name === 'string' || parsed.player.name === null) ||
    !(typeof parsed.player.uuid === 'string' || parsed.player.uuid === null)
  ) {
    throw new Error('The player identity in this recap is invalid.')
  }

  if (!Array.isArray(parsed.pages) || parsed.pages.length !== PAGE_ORDER.length) {
    throw new Error('This recap does not contain all four player pages.')
  }

  const foundTypes = new Set<string>()

  for (const page of parsed.pages) {
    if (
      !isRecord(page) ||
      typeof page.type !== 'string' ||
      !PAGE_ORDER.includes(page.type as PlayerPageType) ||
      typeof page.schemaVersion !== 'number' ||
      !isRecord(page.data)
    ) {
      throw new Error('A page in this recap is invalid.')
    }

    if (foundTypes.has(page.type)) {
      throw new Error(`This recap contains a duplicate ${page.type} page.`)
    }

    foundTypes.add(page.type)
  }

  for (const pageType of PAGE_ORDER) {
    if (!foundTypes.has(pageType)) {
      throw new Error(`This recap is missing its ${pageType} page.`)
    }
  }

  return parsed as unknown as PlayerRecapPayload
}

export function createPlayerRecapUrl(encodedPayload: string, viewerBaseUrl: string): string {
  const url = new URL(viewerBaseUrl)
  url.hash = encodedPayload
  return url.toString()
}
