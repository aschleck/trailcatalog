import { EditableFeature, SaveOp } from './features';
import { SavedSchema } from './schema';

export type SaveEntry = {
  kind: 'feature';
  feature: EditableFeature;
  op: SaveOp;
}|{
  kind: 'schema';
  schema: SavedSchema;
};

/** The writes a FeatureStore makes, which a SaveQueue takes. */
export interface SaveWriter {
  write(op: SaveOp, features: EditableFeature[]): void;
  writeSchema(schema: SavedSchema): void;
}

export interface SaveHooks {
  // Called with the entries that no longer count as unsaved, stamped with their version
  onSaved?: (entries: SaveEntry[]) => void;
  // Called whenever the entry under key changes, with undefined once it saved or was cleared
  persist?: (key: string, entry: SaveEntry|undefined) => void;
}

// The key of the collection's schema among the unsaved, which no feature's uuid can collide with
export const SCHEMA_KEY = 'schema';
export const RETRY_MIN_MS = 5 * 1000;
const RETRY_MAX_MS = 5 * 60 * 1000;

/** Saves features to the server in batches, holding each write until a batch carrying it lands. */
export class SaveQueue implements SaveWriter {

  // One entry per feature and one for the schema, the last write to each. Ordered by when that
  // write happened, which a Map iterates in once we reinsert on every write, so a folder's delete
  // follows its children's.
  private readonly unsaved: Map<string, SaveEntry>;
  // Serialized so that batches land in the order they were written.
  private writes: Promise<void>;
  // Doubles with every failed retry up to RETRY_MAX_MS
  private retryMs: number;
  private retry: ReturnType<typeof setTimeout>|undefined;

  constructor(
      // Resolves with the version the server stamped onto the batch
      private readonly save: (entries: SaveEntry[]) => Promise<bigint>,
      // Returns whether the failure goes away by itself, like the server not answering, so that we
      // retry it
      private readonly onFailure: (e: unknown) => boolean,
      private readonly hooks: SaveHooks = {},
  ) {
    this.unsaved = new Map();
    this.writes = Promise.resolve();
    this.retryMs = RETRY_MIN_MS;
    this.retry = undefined;
  }

  write(op: SaveOp, features: EditableFeature[]): void {
    for (const feature of features) {
      this.set({kind: 'feature', feature, op});
    }
    this.flush();
  }

  writeSchema(schema: SavedSchema): void {
    this.set({kind: 'schema', schema});
    this.flush();
  }

  /** Holds entries that were unsaved when the page last closed, oldest first, without saving. */
  restore(entries: SaveEntry[]): void {
    for (const entry of entries) {
      this.unsaved.set(getSaveKey(entry), entry);
    }
  }

  /** Returns the unsaved entries, oldest first. */
  entries(): SaveEntry[] {
    return [...this.unsaved.values()];
  }

  has(key: string): boolean {
    return this.unsaved.has(key);
  }

  /** Saves whatever is still unsaved, now rather than at a pending retry. */
  flush(): void {
    this.cancelRetry();
    this.writes = this.writes.then(() => this.saveUnsaved());
  }

  // Entries stay unsaved until the batch carrying them lands, so this includes saves in flight.
  hasUnsaved(): boolean {
    return this.unsaved.size > 0;
  }

  /** Forgets the unsaved features. */
  clear(): void {
    this.cancelRetry();
    const keys = [...this.unsaved.keys()];
    this.unsaved.clear();
    for (const key of keys) {
      this.hooks.persist?.(key, undefined);
    }
  }

  dispose(): void {
    this.cancelRetry();
  }

  // A failed batch stays queued. One that onFailure says goes away by itself is tried again after a
  // backoff, and anything else waits for the next flush, because whatever failed it usually fails
  // the retry too and a login dialog somebody closed would open again.
  private saveUnsaved(): Promise<void> {
    if (this.unsaved.size === 0) {
      return Promise.resolve();
    }

    const batch = [...this.unsaved.values()];
    return this.save(batch).then(
        version => {
          const landed = [];
          for (const entry of batch) {
            const saved = entry.kind === 'schema' ? entry.schema : entry.feature;
            const key = getSaveKey(entry);
            saved.version = version;
            // Something written again while the batch was in flight has a newer entry, which
            // still needs saving.
            if (this.unsaved.get(key) === entry) {
              this.unsaved.delete(key);
              this.hooks.persist?.(key, undefined);
              landed.push(entry);
            }
          }
          this.retryMs = RETRY_MIN_MS;
          if (landed.length > 0) {
            this.hooks.onSaved?.(landed);
          }
          return this.saveUnsaved();
        },
        e => {
          if (this.onFailure(e)) {
            this.retryLater();
          }
        });
  }

  // Reinserting orders the entry by its last write.
  private set(entry: SaveEntry): void {
    const key = getSaveKey(entry);
    this.unsaved.delete(key);
    this.unsaved.set(key, entry);
    this.hooks.persist?.(key, entry);
  }

  private retryLater(): void {
    if (this.retry !== undefined) {
      return;
    }
    this.retry = setTimeout(() => {
      this.flush();
    }, this.retryMs);
    this.retryMs = Math.min(2 * this.retryMs, RETRY_MAX_MS);
  }

  private cancelRetry(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
  }
}

export function getSaveKey(entry: SaveEntry): string {
  return entry.kind === 'schema' ? SCHEMA_KEY : entry.feature.id;
}
