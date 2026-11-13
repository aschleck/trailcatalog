import { create } from '@bufbuild/protobuf';

import { checkExists } from 'external/dev_april_corgi+/js/common/asserts';
import { Future } from 'external/dev_april_corgi+/js/common/futures';
import { Service, ServiceResponse } from 'external/dev_april_corgi+/js/corgi/service';
import { DataRequestError } from 'external/dev_april_corgi+/js/data/requestor';
import {
  Collection,
  CollectionSchema as CollectionMessageSchema,
  CreateCollectionResponse,
  GetCollectionResponse,
  GetCollectionResponseSchema,
  ListCollectionsResponse,
  ListCollectionsResponseSchema,
  Role,
  SaveResponse,
} from 'trails_lat/proto/data_pb';

import { isUnanswered, requestData } from '../data/data';
import {
  COLLECTIONS,
  getOfflineDatabase,
  idbRequest,
  readThrough,
  WRITES,
  writeOffline,
} from '../data/offline_db';
import { LoginDeclinedError, LoginService } from '../login/login_service';
import { CollectionSchema } from '../workers/collection_schema';
import { EditableFeature, SaveOp, schemaToWrite, toWrite } from './features';
import { getSaveKey, SaveEntry, SaveQueue } from './save_queue';
import { SavedSchema } from './schema';

// Why a collection's saves failed:
// * loggedOut: they wait on somebody who declined to log in
// * retrying: the server never answered or failed on its end, so they retry by themselves
// * rejected: the server refused them, and they wait for the next edit to try again
export type SaveFailure = 'loggedOut'|'retrying'|'rejected';

/** An unsaved write, the last one to its feature or schema in its collection. */
interface StoredWrite {
  // See Outbox#getOrigin
  origin: string;
  // See save_queue.ts#getSaveKey
  key: string;
  // Orders the writes in a collection, oldest first
  seq: number;
  entry: SaveEntry;
  // Set once the server took the write, which stays until a read of the collection includes it
  saved: boolean;
}

/** A collection made on this device, which the server knows about once serverId is set. */
interface LocalCollection {
  id: string;
  name: string;
  // JSON, like CreateCollectionRequest's
  schema: string;
  serverId: string|undefined;
}

export interface OutboxListener {
  // Writes to the collection landed, and keys says which, see save_queue.ts#getSaveKey
  saved?(origin: string, keys: string[]): void;
  failed?(origin: string, failure: SaveFailure): void;
  // The unsaved writes under keys were discarded
  discarded?(origin: string, keys: string[]): void;
  // The server created a collection made on this device
  created?(origin: string, collection: Collection): void;
}

type Deps = typeof Outbox.deps;

/**
 * Saves every collection's edits, holding them on the device until the server takes them, so that
 * edits made offline survive switching collections and the page closing. It also makes
 * collections on the device, which the server creates on their first save, and answers the reads
 * the page needs offline from the last time the server answered them.
 *
 * Each collection's writes are filed under its origin: the id it was made with on this device, or
 * else its server id. A collection made here keeps its origin after the server names it, so that
 * writes from before and after stay in one queue and in order.
 */
export class Outbox extends Service<Deps> {

  static deps() {
    return {
      services: {
        login: LoginService,
      },
    };
  }

  private readonly login: LoginService;
  // Settles once what the last page left unsaved is back in the queues
  private readonly loaded: Promise<void>;
  private isLoaded: boolean;
  // By origin
  private readonly queues: Map<string, SaveQueue>;
  // The writes the server took since the collection was last read from it, by origin and then by
  // key, which an offline read lays over the stale response
  private readonly saved: Map<string, Map<string, StoredWrite>>;
  private readonly failures: Map<string, SaveFailure>;
  // By the id they were made with
  private readonly locals: Map<string, LocalCollection>;
  // Local ids by the server id their collection got
  private readonly origins: Map<string, string>;
  private readonly creating: Map<string, Promise<string>>;
  // The origins made or written since the page opened, whose saves may ask somebody to log in.
  // Saves left from an earlier page wait until somebody is, or else opening the page would ask out
  // of nowhere.
  private readonly written: Set<string>;
  // Set when somebody declines to log in, so that saves wait for them to log in from the menubar
  // or else every edit asks again
  private declined: boolean;
  private seq: number;
  private readonly listeners: Set<OutboxListener>;

  constructor(response: ServiceResponse<Deps>) {
    super(response);
    this.login = response.deps.services.login;
    this.isLoaded = false;
    this.queues = new Map();
    this.saved = new Map();
    this.failures = new Map();
    this.locals = new Map();
    this.origins = new Map();
    this.creating = new Map();
    this.written = new Set();
    this.declined = false;
    this.seq = 0;
    this.listeners = new Set();
    this.loaded =
        loadOutbox()
            .catch(e => {
              console.error(e);
              return {collections: [], writes: []};
            })
            .then(({collections, writes}) => {
              for (const local of collections) {
                this.locals.set(local.id, local);
                if (local.serverId !== undefined) {
                  this.origins.set(local.serverId, local.id);
                }
              }
              writes.sort((a, b) => a.seq - b.seq);
              for (const write of writes) {
                if (write.saved) {
                  this.getSaved(write.origin).set(write.key, write);
                } else {
                  this.getQueue(write.origin).restore([write.entry]);
                }
                this.seq = Math.max(this.seq, write.seq + 1);
              }
              this.isLoaded = true;
              this.flushAll();
            });
    this.registerDisposer(() => {
      for (const queue of this.queues.values()) {
        queue.dispose();
      }
    });
    this.registerDisposer(this.login.listen(self => {
      if (self.user) {
        this.declined = false;
        this.flushAll();
      }
    }));
    // The backoff can be minutes long by the time the connection comes back.
    this.registerListener(window, 'online', () => {
      this.flushAll();
    });
    this.registerListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.flushAll();
      }
    });
  }

  /** Calls listener for every collection's saves until the returned function is called. */
  listen(listener: OutboxListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Runs action once the queues hold what the last page left unsaved, inline if they already do. */
  whenLoaded(action: () => void): void {
    if (this.isLoaded) {
      action();
    } else {
      this.loaded.then(action);
    }
  }

  getOrigin(id: string): string {
    return this.origins.get(id) ?? id;
  }

  /** Returns whether the collection was made here and the server hasn't created it yet. */
  isLocal(id: string): boolean {
    const local = this.locals.get(id);
    return local !== undefined && local.serverId === undefined;
  }

  /** Makes a collection on this device, which the server creates when its writes first save. */
  createLocal(schema: CollectionSchema): Collection {
    const local = {
      id: crypto.randomUUID(),
      name: `Untitled collection ${new Date().toLocaleDateString()}`,
      schema: JSON.stringify(schema),
      serverId: undefined,
    };
    this.locals.set(local.id, local);
    this.written.add(local.id);
    putLocalCollection(local);
    return toCollection(local);
  }

  write(id: string, op: SaveOp, features: EditableFeature[]): void {
    this.whenLoaded(() => {
      const origin = this.getOrigin(id);
      this.written.add(origin);
      this.getQueue(origin).write(op, features);
    });
  }

  writeSchema(id: string, schema: SavedSchema): void {
    this.whenLoaded(() => {
      const origin = this.getOrigin(id);
      this.written.add(origin);
      this.getQueue(origin).writeSchema(schema);
    });
  }

  /**
   * Returns the writes a read of the collection may lack, oldest first: the saved ones the last
   * read from the server predates, and then the unsaved.
   */
  getPending(id: string): SaveEntry[] {
    const origin = this.getOrigin(id);
    const saved = [...this.saved.get(origin)?.values() ?? []].sort((a, b) => a.seq - b.seq);
    return [
      ...saved.map(write => write.entry),
      ...this.queues.get(origin)?.entries() ?? [],
    ];
  }

  hasPending(id: string, key: string): boolean {
    return this.queues.get(this.getOrigin(id))?.has(key) ?? false;
  }

  getFailure(id: string): SaveFailure|undefined {
    return this.failures.get(this.getOrigin(id));
  }

  /** Returns the collections holding unsaved writes, by every id each goes by. */
  getUnsavedIds(): Set<string> {
    const ids = new Set<string>();
    for (const [origin, queue] of this.queues) {
      if (queue.hasUnsaved()) {
        ids.add(origin);
        const serverId = this.locals.get(origin)?.serverId;
        if (serverId !== undefined) {
          ids.add(serverId);
        }
      }
    }
    return ids;
  }

  /** Forgets the collection's unsaved writes. */
  discard(id: string): void {
    const origin = this.getOrigin(id);
    const queue = this.queues.get(origin);
    if (!queue) {
      return;
    }
    const keys = queue.entries().map(getSaveKey);
    queue.clear();
    this.failures.delete(origin);
    for (const listener of this.listeners) {
      listener.discarded?.(origin, keys);
    }
  }

  /**
   * Resolves with the id the server knows the collection by, creating it there if it was made
   * here, once somebody is logged in.
   */
  resolveServerId(id: string): Promise<string> {
    const origin = this.getOrigin(id);
    return this.requireLogin(origin).then(() => {
      const local = this.locals.get(origin);
      if (!local) {
        return id;
      }
      if (local.serverId !== undefined) {
        return local.serverId;
      }

      let creating = this.creating.get(local.id);
      if (!creating) {
        creating = this.createOnServer(local).finally(() => {
          this.creating.delete(local.id);
        });
        this.creating.set(local.id, creating);
      }
      return creating;
    });
  }

  /**
   * Reads a collection from the server, or else as the server last answered it. A collection made
   * here that the server hasn't created reads as empty.
   */
  readCollection(id: string): Promise<GetCollectionResponse> {
    return this.loaded.then(() => {
      const origin = this.getOrigin(id);
      const local = this.locals.get(origin);
      if (local && local.serverId === undefined) {
        return getLocalResponse(local);
      }

      const serverId = local?.serverId ?? id;
      const asked = this.seq;
      const reading: Future<GetCollectionResponse> =
          requestData('lat.trails.DataService/GetCollection', {id: serverId});
      const answered = reading.then(response => {
        this.forgetSaved(origin, asked);
        return response;
      });
      return readThrough(`collection:${serverId}`, GetCollectionResponseSchema, answered)
          .catch(e => {
            // Made here and never read from the server since, so its writes are all it has.
            if (local && isUnanswered(e)) {
              return getLocalResponse(local);
            }
            throw e;
          });
    });
  }

  /**
   * Lists the user's collections from the server, or else as it last answered, with the ones made
   * here that it doesn't list yet first.
   */
  listCollections(): Promise<ListCollectionsResponse> {
    return this.loaded
        .then(() => {
          const listing: Future<ListCollectionsResponse> =
              requestData('lat.trails.DataService/ListCollections', {});
          return readThrough('collections', ListCollectionsResponseSchema, listing);
        })
        .then(listing => {
          const unlisted =
              [...this.locals.values()]
                  .filter(local => local.serverId === undefined)
                  .map(toCollection)
                  .reverse();
          return create(ListCollectionsResponseSchema, {
            collections: [...unlisted, ...listing.collections],
            shared: listing.shared,
          });
        });
  }

  // A collection that failed in a way only an edit fixes waits for one, or else every time the page
  // shows it would fail again.
  private flushAll(): void {
    for (const [origin, queue] of this.queues) {
      if (queue.hasUnsaved() && this.failures.get(origin) !== 'rejected') {
        queue.flush();
      }
    }
  }

  private getQueue(origin: string): SaveQueue {
    const existing = this.queues.get(origin);
    if (existing) {
      return existing;
    }

    const queue = new SaveQueue(
        entries => this.save(origin, entries),
        e => this.saveFailed(origin, e),
        {
          onSaved: entries => {
            const saved = this.getSaved(origin);
            for (const entry of entries) {
              const write = {origin, key: getSaveKey(entry), seq: this.seq, entry, saved: true};
              this.seq += 1;
              saved.set(write.key, write);
              putWrite(write);
            }
            if (!queue.hasUnsaved()) {
              this.failures.delete(origin);
            }
            const keys = entries.map(getSaveKey);
            for (const listener of this.listeners) {
              listener.saved?.(origin, keys);
            }
          },
          persist: (key, entry) => {
            if (entry) {
              putWrite({origin, key, seq: this.seq, entry, saved: false});
              this.seq += 1;
            } else {
              this.releaseRow(origin, key);
            }
          },
        });
    this.queues.set(origin, queue);
    return queue;
  }

  private getSaved(origin: string): Map<string, StoredWrite> {
    let saved = this.saved.get(origin);
    if (!saved) {
      saved = new Map();
      this.saved.set(origin, saved);
    }
    return saved;
  }

  // Forgets the saved writes from before a read that answered, since it includes them.
  private forgetSaved(origin: string, before: number): void {
    const saved = this.saved.get(origin);
    if (!saved) {
      return;
    }
    for (const [key, write] of saved) {
      if (write.seq < before) {
        saved.delete(key);
        this.releaseRow(origin, key);
      }
    }
  }

  // An unsaved write and a saved one to the same key share a row, which keeps whichever is left or
  // else goes.
  private releaseRow(origin: string, key: string): void {
    if (this.queues.get(origin)?.has(key)) {
      return;
    }
    const saved = this.saved.get(origin)?.get(key);
    if (saved) {
      putWrite(saved);
    } else {
      deleteWrite(origin, key);
    }
  }

  // Resolves with the version the server stamped onto the batch
  private save(origin: string, entries: SaveEntry[]): Promise<bigint> {
    return this.resolveServerId(origin)
        .then(collectionId => {
          const saved: Future<SaveResponse> =
              requestData('lat.trails.DataService/Save', {
                collectionId,
                writes:
                    entries.map(e =>
                        e.kind === 'schema'
                            ? schemaToWrite(e.schema)
                            : toWrite(e.op, e.feature)),
              });
          return saved;
        })
        .then(response => response.version);
  }

  // Returns whether the queue retries by itself
  private saveFailed(origin: string, e: unknown): boolean {
    const failure = getSaveFailure(e);
    // Discarded while the batch was in flight, so nothing is left to fail.
    if (!this.queues.get(origin)?.hasUnsaved()) {
      return false;
    }
    if (failure === 'rejected') {
      console.error(e);
    }
    // The cookie expired while the page still holds the user it had, so the next save asks.
    if (e instanceof DataRequestError && e.code === 401) {
      this.login.forgetUser();
    }
    this.failures.set(origin, failure);
    for (const listener of this.listeners) {
      listener.failed?.(origin, failure);
    }
    return failure === 'retrying';
  }

  private requireLogin(origin: string): Promise<void> {
    if (this.written.has(origin) && !this.declined) {
      return this.login.requireLogin('save').catch(e => {
        if (e instanceof LoginDeclinedError) {
          this.declined = true;
        }
        throw e;
      });
    }
    return Promise.resolve(this.login.self()).then(self => {
      if (!self.user) {
        throw new LoginDeclinedError();
      }
    });
  }

  private createOnServer(local: LocalCollection): Promise<string> {
    const created: Future<CreateCollectionResponse> =
        requestData(
            'lat.trails.DataService/CreateCollection', {name: local.name, schema: local.schema});
    return Promise.resolve(created).then(response => {
      const collection = checkExists(response.collection);
      local.serverId = collection.id;
      this.origins.set(collection.id, local.id);
      putLocalCollection(local);
      for (const listener of this.listeners) {
        listener.created?.(local.id, collection);
      }
      return collection.id;
    });
  }
}

function toCollection(local: LocalCollection): Collection {
  return create(CollectionMessageSchema, {
    id: local.serverId ?? local.id,
    name: local.name,
    role: Role.OWNER,
  });
}

function getLocalResponse(local: LocalCollection): GetCollectionResponse {
  return create(
      GetCollectionResponseSchema, {collection: toCollection(local), schema: local.schema});
}

// A 401 means the login cookie expired while the writes waited.
function getSaveFailure(error: unknown): SaveFailure {
  if (error instanceof LoginDeclinedError
      || (error instanceof DataRequestError && error.code === 401)) {
    return 'loggedOut';
  }
  return isUnanswered(error) ? 'retrying' : 'rejected';
}

function loadOutbox(): Promise<{collections: LocalCollection[]; writes: StoredWrite[]}> {
  const db = getOfflineDatabase();
  if (!db) {
    return Promise.resolve({collections: [], writes: []});
  }

  return db.then(db => {
    const transaction = db.transaction([COLLECTIONS, WRITES], 'readonly');
    return Promise.all([
      idbRequest<LocalCollection[]>(transaction.objectStore(COLLECTIONS).getAll()),
      idbRequest<StoredWrite[]>(transaction.objectStore(WRITES).getAll()),
    ]);
  }).then(([collections, writes]) => ({collections, writes}));
}

function putWrite(write: StoredWrite): void {
  writeOffline(WRITES, store => store.put(write));
}

function deleteWrite(origin: string, key: string): void {
  writeOffline(WRITES, store => store.delete([origin, key]));
}

function putLocalCollection(collection: LocalCollection): void {
  writeOffline(COLLECTIONS, store => store.put(collection));
}
