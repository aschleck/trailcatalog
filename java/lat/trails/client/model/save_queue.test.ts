import { checkExists } from 'external/dev_april_corgi+/js/common/asserts';

import { EditablePoint } from './features';
import { getSaveKey, RETRY_MIN_MS, SaveEntry, SaveQueue } from './save_queue';
import { DEFAULT_COLLECTION_SCHEMA } from './schema';

test('saves features in the order they were written', async () => {
  const saved: string[][] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.resolve(1n);
  }, unexpected);

  queue.write('put', [point('a'), point('b')]);
  queue.write('delete', [point('c')]);
  await settle();

  expect(saved).toEqual([['put a', 'put b', 'delete c']]);
});

test('orders a feature by its last write', async () => {
  const saved: string[][] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.resolve(1n);
  }, unexpected);

  const folder = point('folder');
  const child = point('child');
  queue.write('put', [folder, child]);
  queue.write('delete', [child, folder]);
  await settle();

  expect(saved).toEqual([['delete child', 'delete folder']]);
});

test('stamps the batch version onto what it saved', async () => {
  const queue = new SaveQueue(() => Promise.resolve(7n), unexpected);

  const a = point('a');
  queue.write('put', [a]);
  await settle();

  expect(a.version).toBe(7n);
});

test('keeps a failed batch for the next flush', async () => {
  const saved: string[][] = [];
  let failing = true;
  const failures: unknown[] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return failing ? Promise.reject(new Error('Nobody signed in')) : Promise.resolve(1n);
  }, e => {
    failures.push(e);
    return false;
  });

  queue.write('put', [point('a'), point('b')]);
  await settle();
  expect(failures.length).toBe(1);

  failing = false;
  queue.flush();
  await settle();
  expect(saved).toEqual([['put a', 'put b'], ['put a', 'put b']]);
});

test('retries a failure that goes away by itself, backing off', async () => {
  const delays: number[] = [];
  const pending: Array<() => void> = [];
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((run: () => void, ms: number) => {
    delays.push(ms);
    pending.push(run);
    return 0;
  }) as typeof setTimeout;
  try {
    let attempts = 0;
    const queue = new SaveQueue(() => {
      attempts += 1;
      return Promise.reject(new Error('Offline'));
    }, () => true);

    queue.write('put', [point('a')]);
    await settleMicrotasks();
    checkExists(pending.shift())();
    await settleMicrotasks();

    expect(attempts).toBe(2);
    expect(delays).toEqual([RETRY_MIN_MS, 2 * RETRY_MIN_MS]);
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
});

test('saves a feature again when it was written during its batch', async () => {
  const saved: string[][] = [];
  const versions: bigint[] = [];
  let finish = (version: bigint) => {};
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    versions.push(versionOf(entries[0]));
    return new Promise(resolve => {
      finish = resolve;
    });
  }, unexpected);

  const a = point('a');
  queue.write('put', [a]);
  await settle();
  queue.write('delete', [a]);
  finish(3n);
  await settle();
  finish(4n);
  await settle();

  expect(saved).toEqual([['put a'], ['delete a']]);
  expect(versions).toEqual([0n, 3n]);
  expect(a.version).toBe(4n);
});

test('saves a feature once when flushed while its batch is in flight', async () => {
  const saved: string[][] = [];
  let finish = (version: bigint) => {};
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return new Promise(resolve => {
      finish = resolve;
    });
  }, unexpected);

  queue.write('put', [point('a')]);
  await settle();
  queue.flush();
  finish(1n);
  await settle();

  expect(saved).toEqual([['put a']]);
});

test('reports a save once its features are no longer unsaved', async () => {
  const unsaved: boolean[] = [];
  const queue: SaveQueue = new SaveQueue(() => Promise.resolve(1n), unexpected, {
    onSaved: () => {
      unsaved.push(queue.hasUnsaved());
    },
  });

  queue.write('put', [point('a'), point('b')]);
  await settle();

  expect(unsaved).toEqual([false]);
});

test('forgets what it was holding on clear', async () => {
  const saved: string[][] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.reject(new Error('Nobody signed in'));
  }, () => false);

  queue.write('put', [point('a')]);
  await settle();
  queue.clear();
  queue.flush();
  await settle();

  expect(saved).toEqual([['put a']]);
});

test('saves the schema beside features and stamps its version', async () => {
  const saved: string[][] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.resolve(5n);
  }, unexpected);

  const schema = {schema: DEFAULT_COLLECTION_SCHEMA, version: 0n};
  queue.write('put', [point('a')]);
  queue.writeSchema(schema);
  queue.writeSchema(schema);
  await settle();

  expect(saved).toEqual([['put a', 'put schema']]);
  expect(schema.version).toBe(5n);
});

test('persists each write and forgets it once saved', async () => {
  const persisted: string[] = [];
  let finish = (version: bigint) => {};
  const queue = new SaveQueue(() => new Promise(resolve => {
    finish = resolve;
  }), unexpected, {
    persist: (key, entry) => {
      persisted.push(entry ? `${describe(entry)}` : `forget ${key}`);
    },
  });

  queue.write('put', [point('a')]);
  await settle();
  queue.write('delete', [point('b')]);
  finish(1n);
  await settle();
  finish(2n);
  await settle();

  expect(persisted).toEqual(['put a', 'delete b', 'forget a', 'forget b']);
});

test('saves restored entries in their order without persisting them again', async () => {
  const saved: string[][] = [];
  const persisted: string[] = [];
  const queue = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.resolve(1n);
  }, unexpected, {
    persist: key => {
      persisted.push(key);
    },
  });

  queue.restore([
    {kind: 'feature', op: 'put', feature: point('a')},
    {kind: 'feature', op: 'delete', feature: point('b')},
  ]);
  expect(queue.has('a')).toBe(true);
  queue.flush();
  await settle();

  expect(saved).toEqual([['put a', 'delete b']]);
  expect(persisted).toEqual(['a', 'b']);
});

test('reports the keys a batch saved', async () => {
  const reported: string[][] = [];
  const queue = new SaveQueue(() => Promise.resolve(1n), unexpected, {
    onSaved: entries => {
      reported.push(entries.map(getSaveKey));
    },
  });

  queue.write('put', [point('a')]);
  queue.writeSchema({schema: DEFAULT_COLLECTION_SCHEMA, version: 0n});
  await settle();

  expect(reported).toEqual([['a', 'schema']]);
});

function point(id: string): EditablePoint {
  return {
    kind: 'point',
    id,
    version: 0n,
    data: {},
    latE7: 0,
    lngE7: 0,
    elevationCentimeters: undefined,
  };
}

function describe(entry: SaveEntry): string {
  return entry.kind === 'schema' ? 'put schema' : `${entry.op} ${entry.feature.id}`;
}

function versionOf(entry: SaveEntry): bigint {
  return entry.kind === 'schema' ? entry.schema.version : entry.feature.version;
}

function unexpected(e: unknown): never {
  throw e;
}

async function settleMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; ++i) {
    await Promise.resolve();
  }
}

function settle(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}
