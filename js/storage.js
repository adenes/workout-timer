/**
 * LocalStorage persistence for saved workout sessions, folders,
 * ordering, draft configuration, and audio preferences.
 */

import { DEFAULT_CONFIG, sanitizeConfig } from './timer-engine.js';

const KEYS = {
  SESSIONS: 'cadence_sessions_v1',
  FOLDERS: 'cadence_folders_v1',
  DRAFT: 'cadence_draft_v1',
  PREFS: 'cadence_prefs_v1',
  SEEDED: 'cadence_seeded_v1',
};

export const STARTER_SESSIONS = [
  {
    id: 'starter-full-body-hiit',
    name: 'Full Body HIIT',
    folderId: null,
    order: 0,
    config: {
      activeSeconds: 40,
      restSeconds: 20,
      rounds: 4,
      cycles: 3,
      prepSeconds: 5,
      cycleRestSeconds: 60,
      roundTitles: ['Jumping Jacks', 'Push-ups', 'Bodyweight Squats', 'Plank Hold'],
    },
    updatedAt: 1700000003000,
  },
  {
    id: 'starter-classic-tabata',
    name: 'Classic Tabata',
    folderId: null,
    order: 1,
    config: {
      activeSeconds: 20,
      restSeconds: 10,
      rounds: 8,
      cycles: 1,
      prepSeconds: 5,
      cycleRestSeconds: 0,
      roundTitles: ['', '', '', '', '', '', '', ''],
    },
    updatedAt: 1700000002000,
  },
  {
    id: 'starter-core-circuit',
    name: 'Core Circuit',
    folderId: null,
    order: 2,
    config: {
      activeSeconds: 45,
      restSeconds: 15,
      rounds: 5,
      cycles: 2,
      prepSeconds: 5,
      cycleRestSeconds: 45,
      roundTitles: ['Hollow Hold', 'Bicycle Crunches', 'Mountain Climbers', 'Glute Bridges', 'Dead Bug'],
    },
    updatedAt: 1700000001000,
  },
];

function getDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Fallback to null when storage is disabled
  }
  return null;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeFolderId(folderId, validFolderIds) {
  if (typeof folderId !== 'string' || !folderId) return null;
  if (validFolderIds && !validFolderIds.has(folderId)) return null;
  return folderId;
}

/**
 * Re-assign contiguous 0..N-1 order values per folder group while preserving current order.
 */
function normalizeSessionOrders(sessions) {
  const counters = new Map();
  return sessions.map((s) => {
    const key = s.folderId ?? '__root__';
    const nextOrder = counters.get(key) ?? 0;
    counters.set(key, nextOrder + 1);
    return { ...s, order: nextOrder };
  });
}

export function createStorage(backingStore = getDefaultStorage()) {
  const readJson = (key, fallback) => {
    if (!backingStore) return fallback;
    try {
      const raw = backingStore.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };

  const writeJson = (key, value) => {
    if (!backingStore) return false;
    try {
      backingStore.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };

  function ensureSeeded() {
    if (!backingStore) return;
    if (backingStore.getItem(KEYS.SEEDED)) return;
    const existing = readJson(KEYS.SESSIONS, null);
    if (!Array.isArray(existing)) {
      const seeded = STARTER_SESSIONS.map((s, idx) => ({
        ...s,
        folderId: null,
        order: idx,
        config: sanitizeConfig(s.config),
      }));
      writeJson(KEYS.SESSIONS, seeded);
    }
    try {
      backingStore.setItem(KEYS.SEEDED, '1');
    } catch {
      // Ignore quota/security errors
    }
  }

  // ------------------------------------------------------------------------
  // Folders
  // ------------------------------------------------------------------------

  function listFolders() {
    const raw = readJson(KEYS.FOLDERS, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
      .map((f, idx) => ({
        id: f.id,
        name: f.name.trim() || 'Untitled Folder',
        order: Number.isFinite(Number(f.order)) ? Number(f.order) : idx,
        collapsed: Boolean(f.collapsed),
      }))
      .sort((a, b) => a.order - b.order);
  }

  function _saveFolders(folders) {
    const normalized = folders.map((f, idx) => ({ ...f, order: idx }));
    writeJson(KEYS.FOLDERS, normalized);
    return normalized;
  }

  function createFolder(name) {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) {
      throw new Error('Folder name is required');
    }
    const folders = listFolders();
    const record = {
      id: makeId('folder'),
      name: trimmed.slice(0, 48),
      order: folders.length,
      collapsed: false,
    };
    folders.push(record);
    _saveFolders(folders);
    return record;
  }

  function renameFolder(id, newName) {
    const trimmed = String(newName ?? '').trim();
    if (!trimmed) {
      throw new Error('Folder name is required');
    }
    const folders = listFolders();
    const target = folders.find((f) => f.id === id);
    if (!target) return null;
    target.name = trimmed.slice(0, 48);
    _saveFolders(folders);
    return target;
  }

  function toggleFolderCollapsed(id, explicitState = null) {
    const folders = listFolders();
    const target = folders.find((f) => f.id === id);
    if (!target) return null;
    target.collapsed = explicitState === null ? !target.collapsed : Boolean(explicitState);
    _saveFolders(folders);
    return target;
  }

  function reorderFolder(id, direction) {
    const folders = listFolders();
    const idx = folders.findIndex((f) => f.id === id);
    if (idx < 0) return folders;
    const targetIdx = idx + (direction < 0 ? -1 : 1);
    if (targetIdx < 0 || targetIdx >= folders.length) return folders;
    const [moved] = folders.splice(idx, 1);
    folders.splice(targetIdx, 0, moved);
    return _saveFolders(folders);
  }

  function deleteFolder(id) {
    const folders = listFolders().filter((f) => f.id !== id);
    _saveFolders(folders);

    // Move sessions from deleted folder safely to Ungrouped (root), preserving order
    const sessions = listSessions();
    const rootSessions = sessions.filter((s) => s.folderId === null);
    let nextRootOrder = rootSessions.length;

    const updated = sessions.map((s) => {
      if (s.folderId === id) {
        return { ...s, folderId: null, order: nextRootOrder++ };
      }
      return s;
    });
    writeJson(KEYS.SESSIONS, normalizeSessionOrders(updated));
    return folders;
  }

  // ------------------------------------------------------------------------
  // Sessions
  // ------------------------------------------------------------------------

  function listSessions() {
    ensureSeeded();
    const raw = readJson(KEYS.SESSIONS, []);
    if (!Array.isArray(raw)) return [];
    const validFolderIds = new Set(listFolders().map((f) => f.id));

    return raw
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
      .map((item, idx) => ({
        id: item.id,
        name: item.name.trim() || 'Untitled Workout',
        folderId: normalizeFolderId(item.folderId, validFolderIds),
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : idx,
        config: sanitizeConfig(item.config),
        updatedAt: Number(item.updatedAt) || Date.now(),
      }))
      .sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return b.updatedAt - a.updatedAt;
      });
  }

  function saveSession({ id, name, config, folderId }) {
    const trimmedName = String(name ?? '').trim();
    if (!trimmedName) {
      throw new Error('Session name is required');
    }
    const sessions = listSessions();
    const validFolderIds = new Set(listFolders().map((f) => f.id));
    const cleanConfig = sanitizeConfig(config);
    const now = Date.now();
    const sessionId = id || makeId('session');

    const existingIdx = sessions.findIndex((s) => s.id === sessionId);
    const existing = existingIdx >= 0 ? sessions[existingIdx] : null;
    const resolvedFolderId =
      folderId !== undefined
        ? normalizeFolderId(folderId, validFolderIds)
        : existing
          ? existing.folderId
          : null;

    let order;
    if (existing && existing.folderId === resolvedFolderId) {
      order = existing.order;
    } else {
      const groupCount = sessions.filter(
        (s) => s.id !== sessionId && s.folderId === resolvedFolderId
      ).length;
      order = groupCount;
    }

    const record = {
      id: sessionId,
      name: trimmedName.slice(0, 60),
      folderId: resolvedFolderId,
      order,
      config: cleanConfig,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      sessions[existingIdx] = record;
    } else {
      sessions.push(record);
    }

    const normalized = normalizeSessionOrders(sessions);
    writeJson(KEYS.SESSIONS, normalized);
    return normalized.find((s) => s.id === sessionId) || record;
  }

  function moveSession(sessionId, targetFolderId, targetIndex = null) {
    const sessions = listSessions();
    const validFolderIds = new Set(listFolders().map((f) => f.id));
    const cleanTargetFolderId = normalizeFolderId(targetFolderId, validFolderIds);

    const moving = sessions.find((s) => s.id === sessionId);
    if (!moving) return sessions;

    const others = sessions.filter((s) => s.id !== sessionId);
    const targetGroup = others
      .filter((s) => s.folderId === cleanTargetFolderId)
      .sort((a, b) => a.order - b.order);
    const nonTarget = others.filter((s) => s.folderId !== cleanTargetFolderId);

    const movedSession = { ...moving, folderId: cleanTargetFolderId };
    if (targetIndex === null || targetIndex === undefined) {
      targetGroup.push(movedSession);
    } else {
      const clampedIdx = Math.max(0, Math.min(targetGroup.length, Number(targetIndex)));
      targetGroup.splice(clampedIdx, 0, movedSession);
    }

    const reindexedTarget = targetGroup.map((s, i) => ({ ...s, order: i }));
    const combined = normalizeSessionOrders([...nonTarget, ...reindexedTarget]);
    writeJson(KEYS.SESSIONS, combined);
    return listSessions();
  }

  function reorderSession(sessionId, direction) {
    const sessions = listSessions();
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return sessions;

    const group = sessions
      .filter((s) => s.folderId === target.folderId)
      .sort((a, b) => a.order - b.order);
    const idx = group.findIndex((s) => s.id === sessionId);
    const nextIdx = idx + (direction < 0 ? -1 : 1);
    if (nextIdx < 0 || nextIdx >= group.length) return sessions;

    return moveSession(sessionId, target.folderId, nextIdx);
  }

  function deleteSession(id) {
    const sessions = listSessions().filter((s) => s.id !== id);
    const normalized = normalizeSessionOrders(sessions);
    writeJson(KEYS.SESSIONS, normalized);
    return listSessions();
  }

  function restoreStarterSessions() {
    const existing = listSessions();
    const rootCount = existing.filter((s) => s.folderId === null).length;
    const seeded = STARTER_SESSIONS.map((s, idx) => ({
      ...s,
      folderId: null,
      order: rootCount + idx,
      config: sanitizeConfig(s.config),
      updatedAt: Date.now(),
    }));
    const merged = [...existing];
    for (const item of seeded) {
      if (!merged.some((e) => e.id === item.id)) {
        merged.push(item);
      }
    }
    writeJson(KEYS.SESSIONS, normalizeSessionOrders(merged));
    return listSessions();
  }

  // ------------------------------------------------------------------------
  // Draft & Preferences
  // ------------------------------------------------------------------------

  function loadDraft() {
    const draft = readJson(KEYS.DRAFT, null);
    if (!draft || typeof draft !== 'object') {
      const sessions = listSessions();
      if (sessions.length > 0) {
        return {
          activeSessionId: sessions[0].id,
          config: sanitizeConfig(sessions[0].config),
        };
      }
      return {
        activeSessionId: null,
        config: sanitizeConfig(DEFAULT_CONFIG),
      };
    }

    return {
      activeSessionId: typeof draft.activeSessionId === 'string' ? draft.activeSessionId : null,
      config: sanitizeConfig(draft.config),
    };
  }

  function saveDraft({ activeSessionId, config }) {
    writeJson(KEYS.DRAFT, {
      activeSessionId: activeSessionId ?? null,
      config: sanitizeConfig(config),
    });
  }

  function loadPrefs() {
    const raw = readJson(KEYS.PREFS, {});
    return {
      soundEnabled: raw?.soundEnabled !== false,
      countdownBeeps: raw?.countdownBeeps !== false,
    };
  }

  function savePrefs(prefs) {
    writeJson(KEYS.PREFS, {
      soundEnabled: prefs?.soundEnabled !== false,
      countdownBeeps: prefs?.countdownBeeps !== false,
    });
  }

  return {
    listFolders,
    createFolder,
    renameFolder,
    toggleFolderCollapsed,
    reorderFolder,
    deleteFolder,
    listSessions,
    saveSession,
    moveSession,
    reorderSession,
    deleteSession,
    restoreStarterSessions,
    loadDraft,
    saveDraft,
    loadPrefs,
    savePrefs,
  };
}
