import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalImportDatabase, createId, deleteLocalImportData, getRecordsByIndex, isRecord, openDatabase, removeImportData, transactionDone, writeBatch, writeBatches } from '../indexed-db'

function transaction() {
  return {
    error: null,
    oncomplete: null as ((event: Event) => void) | null,
    onabort: null as ((event: Event) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    objectStore: vi.fn(),
  } as unknown as IDBTransaction & {
    oncomplete: ((event: Event) => void) | null
    onabort: ((event: Event) => void) | null
    onerror: ((event: Event) => void) | null
  }
}

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', { only: (value: unknown) => ({ value }) })
})

afterEach(() => vi.unstubAllGlobals())

describe('IndexedDB helpers', () => {
  it('creates the declared stores and indexes when the database is first opened', async () => {
    const stores = new Map<string, { keyPath: string; indexes: Map<string, { keyPath: string | string[]; options?: IDBIndexParameters }> }>()
    const objectStore = (name: string) => {
      const store = stores.get(name)
      if (!store) throw new Error(`Missing store: ${name}`)
      return {
        indexNames: { contains: (index: string) => store.indexes.has(index) },
        createIndex: (index: string, keyPath: string | string[], options?: IDBIndexParameters) => {
          store.indexes.set(index, { keyPath, options })
        },
      }
    }
    const database = {
      objectStoreNames: { contains: (name: string) => stores.has(name) },
      createObjectStore: (name: string, options: { keyPath: string }) => {
        stores.set(name, { keyPath: options.keyPath, indexes: new Map() })
        return objectStore(name)
      },
      deleteObjectStore: (name: string) => stores.delete(name),
      close: vi.fn(),
    } as unknown as IDBDatabase
    const tx = { objectStore } as unknown as IDBTransaction
    const request: {
      result: IDBDatabase
      transaction: IDBTransaction
      onupgradeneeded: ((event: Event) => void) | null
      onsuccess: ((event: Event) => void) | null
    } = { result: database, transaction: tx, onupgradeneeded: null, onsuccess: null }
    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        queueMicrotask(() => {
          request.onupgradeneeded!(new Event('upgradeneeded'))
          request.onsuccess!(new Event('success'))
        })
        return request
      }),
    })

    await expect(openDatabase()).resolves.toBe(database)
    expect(stores.has('imports')).toBe(true)
    expect(stores.has('players')).toBe(true)
    expect(stores.has('statistics')).toBe(true)
    expect(stores.has('advancements')).toBe(true)
    expect(stores.has('advancementCriteria')).toBe(true)
    expect(stores.has('logEvents')).toBe(true)
    expect(stores.has('sessions')).toBe(true)
    expect(stores.has('pageData')).toBe(true)
    expect(stores.has('sourceFiles')).toBe(true)
    expect(stores.get('players')?.indexes.get('byImportUuid')).toMatchObject({ options: { unique: true } })
  })

  it('creates stable IDs from their parts', () => {
    expect(createId('import', 'player', 'minecraft:custom')).toBe('["import","player","minecraft:custom"]')
    expect(createId()).toBe('[]')
  })

  it('checks plain records without accepting arrays or null', () => {
    expect(isRecord({ value: 1 })).toBe(true)
    expect(isRecord([])).toBe(false)
    expect(isRecord(null)).toBe(false)
    expect(isRecord('value')).toBe(false)
  })

  it('resolves when a transaction completes and rejects when it aborts', async () => {
    const completed = transaction()
    const done = transactionDone(completed)
    completed.oncomplete!(new Event('complete'))
    await expect(done).resolves.toBeUndefined()

    const aborted = transaction()
    const failed = transactionDone(aborted)
    aborted.onabort!(new Event('abort'))
    await expect(failed).rejects.toThrow('transaction was aborted')
  })

  it('writes every record in one transaction and skips empty batches', async () => {
    const tx = transaction()
    const put = vi.fn()
    tx.objectStore = vi.fn(() => ({ put })) as never
    const db = { transaction: vi.fn(() => tx) } as unknown as IDBDatabase

    const pending = writeBatch(db, 'players', [{ id: 'one' }, { id: 'two' }])
    tx.oncomplete!(new Event('complete'))
    await pending

    expect(db.transaction).toHaveBeenCalledWith('players', 'readwrite')
    expect(put).toHaveBeenCalledTimes(2)
    expect(put).toHaveBeenNthCalledWith(1, { id: 'one' })
    expect(put).toHaveBeenNthCalledWith(2, { id: 'two' })

    await writeBatch(db, 'players', [])
    expect(db.transaction).toHaveBeenCalledOnce()
  })

  it('splits large writes into batches of 500', async () => {
    const stored: object[] = []
    const db = {
      transaction: vi.fn(() => {
        const tx = transaction()
        tx.objectStore = vi.fn(() => ({ put: (record: object) => stored.push(record) })) as never
        queueMicrotask(() => tx.oncomplete!(new Event('complete')))
        return tx
      }),
    } as unknown as IDBDatabase

    await writeBatches(db, 'players', Array.from({ length: 501 }, (_, id) => ({ id })))

    expect(db.transaction).toHaveBeenCalledTimes(2)
    expect(stored).toHaveLength(501)
  })

  it('reads records through the requested index and waits for the transaction', async () => {
    const tx = transaction()
    const records = [{ id: 'one' }, { id: 'two' }]
    const request = {
      result: records,
      error: null,
      onsuccess: null as ((event: Event) => void) | null,
      onerror: null as ((event: Event) => void) | null,
    }
    const getAll = vi.fn(() => request as unknown as IDBRequest)
    tx.objectStore = vi.fn(() => ({ index: () => ({ getAll }) })) as never
    const db = { transaction: vi.fn(() => tx) } as unknown as IDBDatabase

    const pending = getRecordsByIndex(db, 'players', 'byImportId', 'import-1')
    request.onsuccess!(new Event('success'))
    tx.oncomplete!(new Event('complete'))

    await expect(pending).resolves.toEqual(records)
    expect(getAll).toHaveBeenCalledWith('import-1')
  })

  it('deletes only records belonging to the requested import', async () => {
    const tx = transaction()
    const removedImports: string[] = []
    const cursorRequests: Array<{
      request: { result: unknown; onsuccess: ((event: Event) => void) | null }
      cursor: { delete: ReturnType<typeof vi.fn>; continue: ReturnType<typeof vi.fn> }
    }> = []
    const transactionStores: string[] = []

    tx.objectStore = vi.fn((name: string) => {
      transactionStores.push(name)
      if (name === 'imports') return { delete: (id: string) => removedImports.push(id) }
      return {
        index: () => ({
          openCursor: () => {
            const cursor = { delete: vi.fn(), continue: vi.fn() }
            const request = { result: cursor as unknown, onsuccess: null as ((event: Event) => void) | null }
            cursorRequests.push({ request, cursor })
            return request
          },
        }),
      }
    }) as never

    const db = { transaction: vi.fn(() => tx) } as unknown as IDBDatabase
    const pending = removeImportData(db, 'import-42')

    expect(removedImports).toEqual(['import-42'])
    expect(transactionStores).toContain('imports')
    expect(cursorRequests.length).toBeGreaterThan(0)

    for (const { request, cursor } of cursorRequests) {
      request.onsuccess!(new Event('cursor'))
      expect(cursor.delete).toHaveBeenCalledOnce()
      request.result = null
      request.onsuccess!(new Event('cursor-end'))
    }
    tx.oncomplete!(new Event('complete'))
    await pending
  })

  it('deletes only the requested import through the public cleanup function', async () => {
    const removedImportIds: string[] = []
    const cursors: Array<{ delete: ReturnType<typeof vi.fn> }> = []
    let completedCursors = 0
    const database = {
      close: vi.fn(),
      onversionchange: null,
      transaction: vi.fn((storeNames: string[]) => {
        const tx: {
          error: null
          oncomplete: ((event: Event) => void) | null
          onabort: ((event: Event) => void) | null
          onerror: ((event: Event) => void) | null
          objectStore: (name: string) => unknown
        } = {
          error: null,
          oncomplete: null,
          onabort: null,
          onerror: null,
          objectStore(name) {
            if (name === 'imports') {
              return { delete: (id: string) => removedImportIds.push(id) }
            }
            return {
              index: () => ({
                openCursor: () => {
                  const request: {
                    result: unknown
                    onsuccess: ((event: Event) => void) | null
                  } = { result: null, onsuccess: null }
                  const cursor = {
                    delete: vi.fn(),
                    continue: () => queueMicrotask(() => {
                      request.result = null
                      request.onsuccess?.(new Event('cursor-end'))
                      completedCursors += 1
                      if (completedCursors === storeNames.length - 1) {
                        queueMicrotask(() => tx.oncomplete?.(new Event('complete')))
                      }
                    }),
                  }
                  cursors.push(cursor)
                  request.result = cursor
                  queueMicrotask(() => request.onsuccess?.(new Event('cursor')))
                  return request
                },
              }),
            }
          },
        }
        return tx as unknown as IDBTransaction
      }),
    } as unknown as IDBDatabase

    const openRequest: {
      result: IDBDatabase
      onsuccess: ((event: Event) => void) | null
      onerror: ((event: Event) => void) | null
      onupgradeneeded: ((event: Event) => void) | null
      onblocked: ((event: Event) => void) | null
    } = {
      result: database,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    }
    const factory = {
      open: vi.fn(() => {
        queueMicrotask(() => openRequest.onsuccess?.(new Event('success')))
        return openRequest
      }),
      deleteDatabase: vi.fn(),
    }
    vi.stubGlobal('indexedDB', factory)

    await deleteLocalImportData('import-42')

    expect(removedImportIds).toEqual(['import-42'])
    expect(database.transaction).toHaveBeenCalledOnce()
    expect(cursors.length).toBeGreaterThan(0)
    expect(cursors.every((cursor) => cursor.delete.mock.calls.length === 1)).toBe(true)
    expect(factory.deleteDatabase).not.toHaveBeenCalled()
    expect(database.close).toHaveBeenCalledOnce()
  })

  it('clears the complete database only through the explicit reset function', async () => {
    const request: { onsuccess: ((event: Event) => void) | null } = { onsuccess: null }
    const factory = {
      open: vi.fn(),
      deleteDatabase: vi.fn(() => {
        queueMicrotask(() => request.onsuccess?.(new Event('success')))
        return request
      }),
    }
    vi.stubGlobal('indexedDB', factory)

    await clearLocalImportDatabase()

    expect(factory.deleteDatabase).toHaveBeenCalledOnce()
    expect(factory.deleteDatabase).toHaveBeenCalledWith('miny-recap')
    expect(factory.open).not.toHaveBeenCalled()
  })

})
