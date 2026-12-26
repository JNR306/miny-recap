const DATABASE_NAME = 'miny-recap'

function deleteDatabase(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('This browser does not support local browser storage.'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME)

    request.onsuccess = () => {
      resolve()
    }

    request.onerror = () => {
      reject(
        request.error ?? new Error('Could not delete the local database.'),
      )
    }

    request.onblocked = () => {
      // The deletion continues once all open database connections are closed.
      // Existing application connections close automatically on versionchange.
    }
  })
}

/**
 * Deletes the complete local database before a new import starts.
 */
export async function clearLocalImportDatabase(): Promise<void> {
  await deleteDatabase()
}

/**
 * Deletes the complete local database after all recap links have been generated.
 *
 * The importId parameter is retained for compatibility with the generator store.
 */
export async function deleteLocalImportData(
  _importId: string,
): Promise<void> {
  await deleteDatabase()
}
