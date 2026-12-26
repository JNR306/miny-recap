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
      durationMs: number
      joinedAt: number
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
  slides: PlayerStorySlide[]
}

export interface UnknownPlayerStorySlide {
  type: string
  [key: string]: unknown
}

export type DecodedPlayerStorySlide =
  | PlayerStorySlide
  | UnknownPlayerStorySlide

export interface DecodedPlayerStoryPayload {
  format: 'miny-recap-story'
  version: 1
  player: {
    uuid: string | null
    name: string | null
  }
  slides: DecodedPlayerStorySlide[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isValidBlock(value: unknown): value is PlayerStoryBlock {
  if (!isRecord(value)) return false

  return (
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    isFiniteNumber(value.count) &&
    value.count >= 0
  )
}

function isValidKnownPlayerStorySlide(
  value: unknown,
): value is PlayerStorySlide {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false
  }

  switch (value.type) {
    case 'welcome':
      return (
        typeof value.quote === 'string' &&
        value.quote.trim().length > 0
      )

    case 'top-5-blocks':
      return (
        Array.isArray(value.blocks) &&
        value.blocks.length <= 5 &&
        value.blocks.every(isValidBlock)
      )

    case 'longest-session':
      return (
        isFiniteNumber(value.durationMs) &&
        value.durationMs >= 0 &&
        isFiniteNumber(value.joinedAt)
      )

    case 'advancements':
      return (
        typeof value.completed === 'number' &&
        Number.isInteger(value.completed) &&
        value.completed >= 0
      )

    default:
      return false
  }
}

function isValidDecodedSlide(
  value: unknown,
): value is DecodedPlayerStorySlide {
  if (!isRecord(value) || typeof value.type !== 'string' || !value.type) {
    return false
  }

  const knownTypes = [
    'welcome',
    'top-5-blocks',
    'longest-session',
    'advancements',
  ]

  if (knownTypes.includes(value.type)) {
    return isValidKnownPlayerStorySlide(value)
  }

  // Future or otherwise unknown slide types are preserved for the viewer.
  return true
}

function isValidStoryEnvelope(
  value: unknown,
): value is Record<string, unknown> & {
  format: 'miny-recap-story'
  version: 1
  player: {
    uuid: string | null
    name: string | null
  }
  slides: unknown[]
} {
  if (
    !isRecord(value) ||
    value.format !== 'miny-recap-story' ||
    value.version !== 1 ||
    !isRecord(value.player) ||
    !isNullableString(value.player.uuid) ||
    !isNullableString(value.player.name) ||
    !Array.isArray(value.slides) ||
    value.slides.length === 0
  ) {
    return false
  }

  return true
}

function isValidPlayerStoryPayload(
  value: unknown,
): value is PlayerStoryPayload {
  if (!isValidStoryEnvelope(value)) return false

  return value.slides.every(isValidKnownPlayerStorySlide)
}

function isValidDecodedStoryPayload(
  value: unknown,
): value is DecodedPlayerStoryPayload {
  if (!isValidStoryEnvelope(value)) return false

  return value.slides.every(isValidDecodedSlide)
}

/**
 * Checks whether a decoded slide can be represented by the current
 * shared story slide types.
 *
 * The viewer applies an additional check against its actual renderer
 * registry because it may be older than the generator.
 */
export function isKnownPlayerStorySlide(
  slide: DecodedPlayerStorySlide,
): slide is PlayerStorySlide {
  return isValidKnownPlayerStorySlide(slide)
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(
      offset,
      Math.min(offset + chunkSize, bytes.length),
    )

    binary += String.fromCharCode(...chunk)
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const base64 = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')

  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

export async function encodePlayerStory(
  payload: PlayerStoryPayload,
): Promise<string> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support compressed recap links.')
  }

  if (!isValidPlayerStoryPayload(payload)) {
    throw new Error('The player story contains invalid or incomplete slide data.')
  }

  const compressedStream = new Blob([JSON.stringify(payload)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))

  const compressed = new Uint8Array(
    await new Response(compressedStream).arrayBuffer(),
  )

  return bytesToBase64Url(compressed)
}

export async function decodePlayerStory(
  encodedPayload: string,
): Promise<DecodedPlayerStoryPayload> {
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

    parsed = JSON.parse(
      await new Response(decompressedStream).text(),
    ) as unknown
  } catch {
    throw new Error(
      'The recap payload could not be decoded. The link may be incomplete or damaged.',
    )
  }

  if (!isValidDecodedStoryPayload(parsed)) {
    throw new Error('This recap contains invalid or unsupported story data.')
  }

  return parsed
}

export function createPlayerStoryUrl(
  encodedPayload: string,
  viewerBaseUrl: string,
): string {
  const url = new URL(viewerBaseUrl)
  url.hash = encodedPayload

  return url.toString()
}
