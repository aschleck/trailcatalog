import { Change, FeatureStore } from './feature_store';
import { EditableFeature, EditableFolder, EditablePoint, snapshot } from './features';
import { SaveEntry, SaveQueue } from './save_queue';
import { DEFAULT_COLLECTION_SCHEMA, removeField } from './schema';

test('undoes and redoes an edit', async () => {
  const {saved, store} = setUp();
  const a = point('a', {name: 'before'});
  store.apply([create(a)]);
  await settle();

  store.apply([{
    id: 'a',
    before: snapshot(a),
    after: {...snapshot(a), data: {name: 'after'}},
  }]);
  store.undo();
  await settle();
  expect(store.get('a')?.data.name).toBe('before');

  store.redo();
  await settle();
  expect(store.get('a')?.data.name).toBe('after');
  expect(saved).toEqual([['put a'], ['put a'], ['put a']]);
});

test('puts back with the version the server last stamped', async () => {
  const versions: bigint[] = [];
  let next = 1n;
  const saves = new SaveQueue(entries => {
    versions.push(...entries.map(versionOf));
    return Promise.resolve(next++);
  }, unexpected);
  const store = new FeatureStore(saves, () => {}, /* readOnly= */ false);

  const a = point('a', {});
  store.apply([create(a)]);
  await settle();
  store.apply([{id: 'a', before: snapshot(a), after: undefined}]);
  await settle();
  store.undo();
  await settle();

  // Created at 0, deleted at the version the create landed at, restored at the delete's.
  expect(versions).toEqual([0n, 1n, 2n]);
  expect(store.get('a')?.version).toBe(3n);
});

test('undoes a folder delete folder first and redoes it children first', async () => {
  const {saved, store} = setUp();
  const folder = folderOf('f');
  const child = point('c', {folder_id: 'f'});
  store.reset([folder, child], /* readOnly= */ false);

  store.apply(
      [...store.descendants('f'), folder]
          .map(f => ({id: f.id, before: snapshot(f), after: undefined})));
  await settle();
  store.undo();
  await settle();
  store.redo();
  await settle();

  expect(saved).toEqual([
    ['delete c', 'delete f'],
    ['put f', 'put c'],
    ['delete c', 'delete f'],
  ]);
});

test('drops edits to a read only collection', async () => {
  const {saved, store} = setUp();
  const a = point('a', {name: 'before'});
  store.reset([a], /* readOnly= */ true);

  store.apply([{id: 'a', before: snapshot(a), after: {...snapshot(a), data: {name: 'after'}}}]);
  store.apply([create(point('b', {}))]);
  store.undo();
  await settle();

  expect(store.get('a')?.data.name).toBe('before');
  expect(store.get('b')).toBeUndefined();
  expect(saved).toEqual([]);
});

test('merges edits that share a key into one undo', () => {
  const {store} = setUp();
  const a = point('a', {name: ''});
  store.reset([a], /* readOnly= */ false);

  for (const name of ['L', 'Le', 'Les']) {
    const live = store.get('a')!;
    store.apply(
        [{id: 'a', before: snapshot(live), after: {...snapshot(live), data: {name}}}], 'name');
  }
  store.undo();

  expect(store.get('a')?.data.name).toBe('');
  expect(store.canUndo).toBe(false);
});

test('drops the redo stack on a new edit', () => {
  const {store} = setUp();
  store.apply([create(point('a', {}))]);
  store.undo();
  expect(store.canRedo).toBe(true);

  store.apply([create(point('b', {}))]);
  expect(store.canRedo).toBe(false);
});

test('puts a feature whose folder is gone at the root', () => {
  const {store} = setUp();
  const orphan = point('a', {folder_id: 'missing'});
  store.reset([orphan], /* readOnly= */ false);

  expect(store.children(undefined)).toEqual([orphan]);
});

test('hangs a cycle of folders at the root', () => {
  const {store} = setUp();
  const a: EditableFolder = {...folderOf('a'), data: {folder_id: 'b'}};
  const b: EditableFolder = {...folderOf('b'), data: {folder_id: 'a'}};
  const inside = point('c', {folder_id: 'a'});
  store.reset([a, b, inside], /* readOnly= */ false);

  expect(store.children(undefined)).toEqual([a]);
  expect(store.descendants('a')).toEqual([b, inside]);
});

test('undoes and redoes a schema edit', async () => {
  const {saved, store} = setUp();
  const after = removeField(DEFAULT_COLLECTION_SCHEMA, {kind: 'line', id: 'stroke'});
  store.setSchema(after);
  await settle();
  expect(store.schema()).toBe(after);

  store.undo();
  await settle();
  expect(store.schema()).toBe(DEFAULT_COLLECTION_SCHEMA);

  store.redo();
  await settle();
  expect(store.schema()).toBe(after);
  expect(saved).toEqual([['put schema'], ['put schema'], ['put schema']]);
});

test('merges schema edits sharing a merge key into one undo', () => {
  const {store} = setUp();
  const first = removeField(DEFAULT_COLLECTION_SCHEMA, {kind: 'line', id: 'stroke'});
  const second = removeField(first, {kind: 'point', id: 'fill'});
  store.setSchema(first, 'fields');
  store.setSchema(second, 'fields');

  store.undo();
  expect(store.schema()).toBe(DEFAULT_COLLECTION_SCHEMA);
  expect(store.canUndo).toBe(false);
});

function setUp(): {saved: string[][]; store: FeatureStore} {
  const saved: string[][] = [];
  const saves = new SaveQueue(entries => {
    saved.push(entries.map(describe));
    return Promise.resolve(1n);
  }, unexpected);
  return {saved, store: new FeatureStore(saves, () => {}, /* readOnly= */ false)};
}

function create(feature: EditableFeature): Change {
  return {id: feature.id, before: undefined, after: snapshot(feature)};
}

function folderOf(id: string): EditableFolder {
  return {kind: 'folder', id, version: 0n, data: {}};
}

function point(id: string, data: EditablePoint['data']): EditablePoint {
  return {
    kind: 'point',
    id,
    version: 0n,
    data,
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

function settle(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}
