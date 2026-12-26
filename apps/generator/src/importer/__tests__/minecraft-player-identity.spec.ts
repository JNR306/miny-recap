import { describe, expect, it } from 'vitest'
import { getLogUuidNamePair } from '../minecraft-log-parser'

describe('Minecraft player UUID and username extraction', () => {
  it('extracts a standard Minecraft authentication message', () => {
    expect(
      getLogUuidNamePair(
        'UUID of player Steve is a1b2c3d4-e5f6-7890-1234-567890abcdef',
      ),
    ).toEqual({
      name: 'Steve',
      uuid: 'a1b2c3d4-e5f6-7890-1234-567890abcdef',
    })
  })

  it('extracts usernames containing numbers and underscores', () => {
    expect(
      getLogUuidNamePair(
        'UUID of player Player_123 is 04dee3dc-4aab-46fb-a860-9cc5e3114ff3',
      ),
    ).toEqual({
      name: 'Player_123',
      uuid: '04dee3dc-4aab-46fb-a860-9cc5e3114ff3',
    })
  })

  it('extracts the standard message when surrounded by a log prefix', () => {
    expect(
      getLogUuidNamePair(
        '[User Authenticator #1/INFO]: UUID of player Steve is a1b2c3d4-e5f6-7890-1234-567890abcdef',
      ),
    ).toEqual({
      name: 'Steve',
      uuid: 'a1b2c3d4-e5f6-7890-1234-567890abcdef',
    })
  })

  it('normalizes uppercase UUIDs to lowercase', () => {
    expect(
      getLogUuidNamePair(
        'UUID of player Steve is A1B2C3D4-E5F6-7890-1234-567890ABCDEF',
      ),
    ).toEqual({
      name: 'Steve',
      uuid: 'a1b2c3d4-e5f6-7890-1234-567890abcdef',
    })
  })

  it('extracts a Floodgate player identity', () => {
    expect(
      getLogUuidNamePair(
        '[floodgate] Floodgate player logged in as .Steve joined (UUID: 00000000-0000-0000-0009-000000000001)',
      ),
    ).toEqual({
      name: '.Steve',
      uuid: '00000000-0000-0000-0009-000000000001',
    })
  })

  it('extracts a Floodgate identity without a username prefix', () => {
    expect(
      getLogUuidNamePair(
        'Floodgate player logged in as Steve joined (UUID: 00000000-0000-0000-0009-000000000001)',
      ),
    ).toEqual({
      name: 'Steve',
      uuid: '00000000-0000-0000-0009-000000000001',
    })
  })

  it('extracts a Floodgate username containing underscores', () => {
    expect(
      getLogUuidNamePair(
        '[floodgate] Floodgate player logged in as .Steve_123 joined (UUID: 00000000-0000-0000-0009-000000000001)',
      ),
    ).toEqual({
      name: '.Steve_123',
      uuid: '00000000-0000-0000-0009-000000000001',
    })
  })

  it('extracts an identity from a serialized GameProfile', () => {
    expect(
      getLogUuidNamePair(
        'com.mojang.authlib.GameProfile@33d11414[id=6e6da58d-7eb6-486a-8a4c-209556a4ecb2,name=Steve,properties={}] lost connection: Disconnected',
      ),
    ).toEqual({
      name: 'Steve',
      uuid: '6e6da58d-7eb6-486a-8a4c-209556a4ecb2',
    })
  })

  it('extracts a GameProfile without an object hash', () => {
    expect(
      getLogUuidNamePair(
        'GameProfile[id=7cb36500-6c05-3268-a52e-005a52dc27fa,name=Player_123,properties={}]',
      ),
    ).toEqual({
      name: 'Player_123',
      uuid: '7cb36500-6c05-3268-a52e-005a52dc27fa',
    })
  })

  it('extracts a GameProfile with additional profile properties', () => {
    expect(
      getLogUuidNamePair(
        'com.mojang.authlib.GameProfile@75c28d85[id=7cb36500-6c05-3268-a52e-005a52dc27fa,name=Player_123,properties={textures=[...],legacy=false}]',
      ),
    ).toEqual({
      name: 'Player_123',
      uuid: '7cb36500-6c05-3268-a52e-005a52dc27fa',
    })
  })

  it('rejects an invalid UUID', () => {
    expect(
      getLogUuidNamePair(
        'UUID of player Steve is not-a-valid-uuid',
      ),
    ).toBeNull()
  })

  it('rejects a missing player name', () => {
    expect(
      getLogUuidNamePair(
        'UUID of player is a1b2c3d4-e5f6-7890-1234-567890abcdef',
      ),
    ).toBeNull()
  })

  it('rejects an invalid GameProfile UUID', () => {
    expect(
      getLogUuidNamePair(
        'GameProfile[id=invalid,name=Steve,properties={}]',
      ),
    ).toBeNull()
  })

  it('does not extract unrelated log messages', () => {
    expect(
      getLogUuidNamePair('Steve joined the game'),
    ).toBeNull()

    expect(
      getLogUuidNamePair(
        'Steve logged in with entity id 3 at ([world] 0, 64, 0)',
      ),
    ).toBeNull()

    expect(
      getLogUuidNamePair(
        'Steve lost connection: Disconnected',
      ),
    ).toBeNull()
  })
})
