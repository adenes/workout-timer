import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage, parseImportPayload } from '../js/storage.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

describe('JSON export and import', () => {
  it('exports all sessions or only selected sessions with referenced folders only', () => {
    const api = createStorage(createMemoryStorage());
    const hiit = api.createFolder('HIIT');
    const strength = api.createFolder('Strength');
    api.createFolder('Unused Folder');

    api.moveSession('starter-full-body-hiit', hiit.id);
    api.moveSession('starter-core-circuit', strength.id);

    // Export all -> includes all 3 sessions & all 3 folders
    const full = api.exportData();
    assert.equal(full.app, 'cadence-workout-timer');
    assert.equal(full.version, 1);
    assert.equal(full.sessions.length, 3);
    assert.equal(full.folders.length, 3);

    // Export selected -> only Full Body HIIT and its HIIT folder
    const partial = api.exportData(['starter-full-body-hiit']);
    assert.equal(partial.sessions.length, 1);
    assert.equal(partial.sessions[0].name, 'Full Body HIIT');
    assert.equal(partial.folders.length, 1);
    assert.equal(partial.folders[0].name, 'HIIT');
  });

  it('imports all or selected sessions, deduplicates folders by name, and respects overwriteExisting', () => {
    const source = createStorage(createMemoryStorage());
    const hiit = source.createFolder('HIIT');
    source.moveSession('starter-full-body-hiit', hiit.id);
    source.moveSession('starter-classic-tabata', hiit.id);
    const json = JSON.stringify(source.exportData());

    // Target device already has a "hiit" folder (different case & id)
    const target = createStorage(createMemoryStorage());
    const existingHiit = target.createFolder('hiit');

    const parsed = parseImportPayload(json);
    assert.equal(parsed.sessions.length, 3);

    // Import only 1 selected session (Full Body HIIT) in safe non-overwrite mode
    const res1 = target.importData(parsed, {
      selectedIds: ['starter-full-body-hiit'],
      overwriteExisting: false,
    });
    assert.equal(res1.importedCount, 1);
    assert.equal(res1.updatedCount, 0);
    assert.equal(res1.createdFoldersCount, 0, 'Should reuse existing hiit folder by name');
    assert.equal(target.listFolders().length, 1);
    assert.equal(target.listSessions().length, 4, 'Should add a copy without overwriting existing');

    const copied = target
      .listSessions()
      .find((s) => s.folderId === existingHiit.id && s.name === 'Full Body HIIT');
    assert.ok(copied);
    assert.notEqual(copied.id, 'starter-full-body-hiit');

    // Now test overwriteExisting = true with modified config
    const modifiedPayload = {
      ...parsed,
      sessions: parsed.sessions.map((s) =>
        s.id === 'starter-classic-tabata'
          ? { ...s, name: 'Tabata Updated', config: { ...s.config, activeSeconds: 25 } }
          : s
      ),
    };
    const res2 = target.importData(modifiedPayload, {
      selectedIds: ['starter-classic-tabata'],
      overwriteExisting: true,
    });
    assert.equal(res2.importedCount, 1);
    assert.equal(res2.updatedCount, 1);
    assert.equal(target.listSessions().length, 4);
    const updated = target.listSessions().find((s) => s.id === 'starter-classic-tabata');
    assert.equal(updated.name, 'Tabata Updated');
    assert.equal(updated.config.activeSeconds, 25);
    assert.equal(updated.folderId, existingHiit.id);
  });

  it('parses bare arrays and rejects invalid JSON cleanly', () => {
    const bare = parseImportPayload(
      JSON.stringify([
        { name: 'Quick Plank', config: { activeSeconds: 60, restSeconds: 15, rounds: 3, cycles: 1 } },
      ])
    );
    assert.equal(bare.sessions.length, 1);
    assert.equal(bare.sessions[0].name, 'Quick Plank');
    assert.equal(bare.sessions[0].config.activeSeconds, 60);

    assert.throws(() => parseImportPayload('{bad json'), /Invalid JSON/);
    assert.throws(() => parseImportPayload('{"sessions": []}'), /No valid workout sessions/);
  });
});
