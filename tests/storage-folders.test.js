import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../js/storage.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

describe('folders, reordering, and moving sessions', () => {
  it('creates, renames, reorders, toggles collapse, and safely deletes folders', () => {
    const api = createStorage(createMemoryStorage());

    const f1 = api.createFolder('Upper Body');
    const f2 = api.createFolder('Lower Body');
    const f3 = api.createFolder('Cardio');
    assert.deepEqual(
      api.listFolders().map((f) => f.name),
      ['Upper Body', 'Lower Body', 'Cardio']
    );

    // Reorder Cardio up once -> between Upper Body and Lower Body
    api.reorderFolder(f3.id, -1);
    assert.deepEqual(
      api.listFolders().map((f) => f.name),
      ['Upper Body', 'Cardio', 'Lower Body']
    );

    // Rename & toggle collapsed state
    api.renameFolder(f2.id, 'Legs & Glutes');
    api.toggleFolderCollapsed(f1.id);
    const afterRename = api.listFolders();
    assert.equal(afterRename.find((f) => f.id === f2.id).name, 'Legs & Glutes');
    assert.equal(afterRename.find((f) => f.id === f1.id).collapsed, true);

    // Move a session into f1, then delete f1 -> session must remain safely in Ungrouped
    const starter = api.listSessions()[0];
    api.moveSession(starter.id, f1.id);
    assert.equal(api.listSessions().find((s) => s.id === starter.id).folderId, f1.id);

    api.deleteFolder(f1.id);
    assert.equal(api.listFolders().length, 2);
    const rescued = api.listSessions().find((s) => s.id === starter.id);
    assert.ok(rescued, 'Session must not be lost when its folder is deleted');
    assert.equal(rescued.folderId, null);
  });

  it('reorders sessions within a folder and moves sessions between folders cleanly', () => {
    const api = createStorage(createMemoryStorage());
    const initial = api.listSessions();
    assert.deepEqual(
      initial.map((s) => s.name),
      ['Full Body HIIT', 'Classic Tabata', 'Core Circuit']
    );

    // Reorder root sessions: move Core Circuit up to index 1, then index 0
    api.reorderSession('starter-core-circuit', -1);
    assert.deepEqual(
      api.listSessions().map((s) => s.name),
      ['Full Body HIIT', 'Core Circuit', 'Classic Tabata']
    );

    api.reorderSession('starter-core-circuit', -1);
    assert.deepEqual(
      api.listSessions().map((s) => s.name),
      ['Core Circuit', 'Full Body HIIT', 'Classic Tabata']
    );

    // Create two folders and move sessions between them
    const strength = api.createFolder('Strength');
    const hiit = api.createFolder('HIIT');

    api.moveSession('starter-full-body-hiit', hiit.id);
    api.moveSession('starter-classic-tabata', hiit.id);
    api.moveSession('starter-core-circuit', strength.id);

    const hiitList = api.listSessions().filter((s) => s.folderId === hiit.id);
    assert.deepEqual(
      hiitList.map((s) => s.name),
      ['Full Body HIIT', 'Classic Tabata']
    );

    // Reorder inside HIIT folder
    api.reorderSession('starter-classic-tabata', -1);
    assert.deepEqual(
      api
        .listSessions()
        .filter((s) => s.folderId === hiit.id)
        .map((s) => s.name),
      ['Classic Tabata', 'Full Body HIIT']
    );

    // Move session from HIIT into Strength at index 0
    api.moveSession('starter-classic-tabata', strength.id, 0);
    assert.deepEqual(
      api
        .listSessions()
        .filter((s) => s.folderId === strength.id)
        .map((s) => s.name),
      ['Classic Tabata', 'Core Circuit']
    );

    // Move back to Ungrouped (null)
    api.moveSession('starter-classic-tabata', null);
    assert.equal(
      api.listSessions().find((s) => s.id === 'starter-classic-tabata').folderId,
      null
    );
  });

  it('migrates legacy sessions without folderId or order seamlessly', () => {
    const store = createMemoryStorage();
    store.setItem('cadence_seeded_v1', '1');
    store.setItem(
      'cadence_sessions_v1',
      JSON.stringify([
        { id: 'legacy-1', name: 'Old A', config: { activeSeconds: 30 }, updatedAt: 100 },
        { id: 'legacy-2', name: 'Old B', config: { activeSeconds: 45 }, updatedAt: 200 },
      ])
    );

    const api = createStorage(store);
    const loaded = api.listSessions();
    assert.deepEqual(
      loaded.map((s) => ({ id: s.id, folderId: s.folderId, order: s.order })),
      [
        { id: 'legacy-1', folderId: null, order: 0 },
        { id: 'legacy-2', folderId: null, order: 1 },
      ]
    );
  });
});
