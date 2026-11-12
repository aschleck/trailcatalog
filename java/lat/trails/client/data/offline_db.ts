import { DescMessage, fromBinary, MessageShape, toBinary } from '@bufbuild/protobuf';

import { isUnanswered } from './data';

/** The object stores in the offline database. */
export const COLLECTIONS = 'collections';
export const RESPONSES = 'responses';
export const WRITES = 'writes';

interface StoredResponse {
  key: string;
  bytes: Uint8Array;
}

let database: Promise<IDBDatabase>|undefined;

/**
 * Returns the database that keeps what the page needs offline, or undefined without IndexedDB, as
 * in tests and server renders.
 */
export function getOfflineDatabase(): Promise<IDBDatabase>|undefined {
  if (typeof indexedDB === 'undefined') {
    return undefined;
  }

  if (!database) {
    const opening = indexedDB.open('trails_lat_offline', 1);
    opening.onupgradeneeded = () => {
      const db = opening.result;
      db.createObjectStore(COLLECTIONS, {keyPath: 'id'});
      db.createObjectStore(RESPONSES, {keyPath: 'key'});
      db.createObjectStore(WRITES, {keyPath: ['origin', 'key']});
    };
    database = idbRequest(opening);
  }
  return database;
}

/**
 * Writes to an object store without waiting. IndexedDB runs transactions on the same store in the
 * order they were made, so a later write always lands after an earlier one.
 */
export function writeOffline(store: string, action: (store: IDBObjectStore) => IDBRequest): void {
  getOfflineDatabase()?.then(db => {
    action(db.transaction(store, 'readwrite').objectStore(store));
  }).catch(e => {
    console.error(e);
  });
}

function readOffline<T>(
    store: string, action: (store: IDBObjectStore) => IDBRequest): Promise<T|undefined> {
  const db = getOfflineDatabase();
  if (!db) {
    return Promise.resolve(undefined);
  }
  return db.then(db => idbRequest<T>(action(db.transaction(store, 'readonly').objectStore(store))));
}

/**
 * Resolves with what the server answers, or else with what it answered last time when it doesn't
 * answer at all. Anything else it says is its answer, so that rejects.
 */
export function readThrough<D extends DescMessage>(
    key: string,
    schema: D,
    reading: Promise<MessageShape<D>>): Promise<MessageShape<D>> {
  return reading.then(
      response => {
        writeOffline(
            RESPONSES,
            store => store.put({key, bytes: toBinary(schema, response)} satisfies StoredResponse));
        return response;
      },
      e => {
        if (!isUnanswered(e)) {
          throw e;
        }
        return readOffline<StoredResponse>(RESPONSES, store => store.get(key)).then(stored => {
          if (!stored) {
            throw e;
          }
          return fromBinary(schema, stored.bytes);
        });
      });
}

/** Forgets every read readThrough kept, which belong to whoever was logged in. */
export function forgetReads(): Promise<void> {
  const db = getOfflineDatabase();
  if (!db) {
    return Promise.resolve();
  }
  return db.then(db =>
      idbRequest(db.transaction(RESPONSES, 'readwrite').objectStore(RESPONSES).clear()));
}

export function idbRequest<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result as T);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}
