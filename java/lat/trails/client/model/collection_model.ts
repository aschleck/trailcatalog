import { declareEvent } from 'external/dev_april_corgi+/js/corgi/events';
import { Model, ModelResponse } from 'external/dev_april_corgi+/js/corgi/model';
import {
  Collection,
  GetCollectionResponse,
  GetCurrentUserResponse,
} from 'trails_lat/proto/data_pb';

import { canEdit } from '../data/collection_data';
import { LoginService } from '../login/login_service';
import { FeatureStore } from './feature_store';
import { EditableFeature, featuresFromProto } from './features';
import { Outbox, SaveFailure } from './outbox';
import { SaveEntry } from './save_queue';
import { DEFAULT_COLLECTION_SCHEMA, parseCollectionSchema, SavedSchema } from './schema';

// A collection made on this device, which the first edit to an unnamed one makes
export const COLLECTION_CREATED = declareEvent<{collection: Collection}>('collectionCreated');
// The server created the open collection, which goes by the server's id from now on
export const COLLECTION_UPLOADED = declareEvent<{collection: Collection}>('collectionUploaded');
// The store already holds the response's features when this lands. Undefined when the load failed.
export const COLLECTION_LOADED =
    declareEvent<{response: GetCollectionResponse|undefined}>('collectionLoaded');
export const COLLECTION_LOADING = declareEvent<{}>('collectionLoading');
export const FEATURES_CHANGED = declareEvent<{}>('featuresChanged');
// Some writes landed and no longer count as unsaved
export const FEATURES_SAVED = declareEvent<{}>('featuresSaved');
export const SAVE_FAILED = declareEvent<{failure: SaveFailure}>('saveFailed');

type Deps = typeof CollectionModel.deps;

/**
 * Holds the collection the viewer has open: which one it is and its features, with the edits the
 * outbox hasn't saved yet laid over them. It makes a collection on the first edit when the URL
 * names none.
 */
export class CollectionModel extends Model<Deps> {

  static deps() {
    return {
      services: {
        login: LoginService,
        outbox: Outbox,
      },
    };
  }

  readonly store: FeatureStore;
  readonly outbox: Outbox;
  private readonly login: LoginService;
  // The collection id from the URL, or the one we made
  private id: string|undefined;
  // Moves with every collection opened or loaded, so that a slow load of an earlier one is dropped
  private generation: number;
  // Set from load until its response lands
  private loading: boolean;

  constructor(response: ModelResponse<Deps>) {
    super(response);
    this.login = response.deps.services.login;
    this.outbox = response.deps.services.outbox;
    // Read only until start, which knows whether a collection is loading into it
    this.store =
        new FeatureStore(
            {
              write: (op, features) => {
                this.outbox.write(this.getOrCreateId(), op, features);
              },
              writeSchema: schema => {
                this.outbox.writeSchema(this.getOrCreateId(), schema);
              },
            },
            () => {
              this.broadcast(FEATURES_CHANGED, {});
            },
            /* readOnly= */ true);
    this.id = undefined;
    this.generation = 0;
    this.loading = false;
    this.registerDisposer(this.outbox.listen({
      saved: origin => {
        if (this.isOpenOrigin(origin)) {
          this.broadcast(FEATURES_SAVED, {});
        }
      },
      failed: (origin, failure) => {
        if (this.isOpenOrigin(origin)) {
          this.broadcast(SAVE_FAILED, {failure});
        }
      },
      created: (origin, collection) => {
        if (this.isOpenOrigin(origin)) {
          this.id = collection.id;
          this.broadcast(COLLECTION_UPLOADED, {collection});
        }
      },
    }));
    this.registerDisposer(this.login.listen(response => {
      this.signedIn(response);
    }));
  }

  hasUnsaved(): boolean {
    return this.id !== undefined && this.outbox.hasUnsaved(this.id);
  }

  getFailure(): SaveFailure|undefined {
    return this.id !== undefined ? this.outbox.getFailure(this.id) : undefined;
  }

  getGeneration(): number {
    return this.generation;
  }

  getId(): string|undefined {
    return this.id;
  }

  isLocal(): boolean {
    return this.id !== undefined && this.outbox.isLocal(this.id);
  }

  /**
   * Opens the collection the page rendered with. The store starts empty and read only, and a reset
   * would empty the rows the server rendered before the load replaces them.
   */
  start(id: string|undefined, load: boolean): void {
    this.id = id;
    if (id === undefined) {
      this.store.reset([], /* readOnly= */ false);
    } else if (load) {
      this.load(id);
    }
  }

  /** Empties the store and opens id, which is read only until it loads. */
  open(id: string|undefined): void {
    this.id = id;
    this.generation += 1;
    this.loading = false;
    this.store.reset([], /* readOnly= */ id !== undefined);
    if (id !== undefined) {
      this.load(id);
    }
  }

  /** Forgets the open collection's unsaved edits and reads it again. */
  discardUnsaved(): void {
    if (this.id !== undefined) {
      this.outbox.discard(this.id);
      this.load(this.id);
    }
  }

  /**
   * Resolves with the server's id for the open collection, making one if the URL names none and
   * waiting for the server to create one made here.
   */
  current(): Promise<string> {
    return this.outbox.resolveServerId(this.getOrCreateId());
  }

  /** Returns the open collection if it can be edited, or else makes a new one without opening it. */
  getWritableId(): string {
    if (this.id === undefined || !this.store.isReadOnly()) {
      return this.getOrCreateId();
    }
    return this.outbox.createLocal(DEFAULT_COLLECTION_SCHEMA).id;
  }

  /**
   * Saves a feature made outside of the store into a collection, which shows it if it's the open
   * one. Undo leaves it alone, since nobody made it here.
   */
  addSaved(collectionId: string, feature: EditableFeature): void {
    this.outbox.write(collectionId, 'put', [feature]);
    // A load in flight lays the write over what it read.
    if (this.isOpen(collectionId) && !this.loading) {
      this.store.insert(feature);
    }
  }

  isOpen(collectionId: string): boolean {
    return this.isOpenOrigin(this.outbox.getOrigin(collectionId));
  }

  private getOrCreateId(): string {
    if (this.id === undefined) {
      const collection = this.outbox.createLocal(this.store.schema());
      this.id = collection.id;
      this.broadcast(COLLECTION_CREATED, {collection});
    }
    return this.id;
  }

  private isOpenOrigin(origin: string): boolean {
    return this.id !== undefined && this.outbox.getOrigin(this.id) === origin;
  }

  // The unsaved writes are the same objects the store holds, so that a save stamps its version on
  // the live feature.
  private load(id: string): void {
    this.generation += 1;
    const generation = this.generation;
    this.loading = true;
    this.broadcast(COLLECTION_LOADING, {});
    this.outbox.readCollection(id)
        .then(response => {
          if (generation !== this.generation) {
            return;
          }
          this.loading = false;
          const pending = this.outbox.getPending(id);
          this.store.reset(
              applyPending(featuresFromProto(response), pending),
              !canEdit(response.collection),
              getPendingSchema(pending) ?? {
                schema: parseCollectionSchema(response.schema),
                version: response.schemaVersion,
              });
          const collection = response.collection;
          if (collection && collection.id !== this.id) {
            this.id = collection.id;
            this.broadcast(COLLECTION_UPLOADED, {collection});
          }
          this.broadcast(COLLECTION_LOADED, {response});
        })
        .catch(e => {
          console.error(e);
          if (generation === this.generation) {
            this.loading = false;
            this.broadcast(COLLECTION_LOADED, {response: undefined});
          }
        });
  }

  // Somebody who signed in may have edit rights to a collection they could only view.
  private signedIn(response: GetCurrentUserResponse): void {
    if (response.user && this.id !== undefined && this.store.isReadOnly()) {
      this.load(this.id);
    }
  }
}

function applyPending(features: EditableFeature[], pending: SaveEntry[]): EditableFeature[] {
  const byId = new Map(features.map(feature => [feature.id, feature]));
  for (const entry of pending) {
    if (entry.kind !== 'feature') {
      continue;
    }
    if (entry.op === 'put') {
      byId.set(entry.feature.id, entry.feature);
    } else {
      byId.delete(entry.feature.id);
    }
  }
  return [...byId.values()];
}

function getPendingSchema(pending: SaveEntry[]): SavedSchema|undefined {
  const entry = pending.find(entry => entry.kind === 'schema');
  return entry?.kind === 'schema' ? entry.schema : undefined;
}
