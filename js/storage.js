/**
 * LocalStorage persistence for saved workout sessions, draft configuration,
 * and audio preferences.
 */

import { DEFAULT_CONFIG, sanitizeConfig } from './timer-engine.js';

const KEYS = {
  SESSIONS: 'cadence_sessions_v1',
  DRAFT: 'cadence_draft_v1',
  PREFS: 'cadence_prefs_v1',
  SEEDED: 'cadence_seeded_v1',
};

export const STARTER_SESSIONS = [
  {
    id: 'starter-full-body-hiit',
    name: 'Full Body HIIT',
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
      const seeded = STARTER_SESSIONS.map((s) => ({
        ...s,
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

  function listSessions() {
    ensureSeeded();
    const raw = readJson(KEYS.SESSIONS, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
      .map((item) => ({
        id: item.id,
        name: item.name.trim() || 'Untitled Workout',
        config: sanitizeConfig(item.config),
        updatedAt: Number(item.updatedAt) || Date.now(),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function saveSession({ id, name, config }) {
    const trimmedName = String(name ?? '').trim();
    if (!trimmedName) {
      throw new Error('Session name is required');
    }
    const sessions = listSessions();
    const cleanConfig = sanitizeConfig(config);
    const now = Date.now();
    const sessionId =
      id || `session-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const record = {
      id: sessionId,
      name: trimmedName.slice(0, 60),
      config: cleanConfig,
      updatedAt: now,
    };

    const existingIdx = sessions.findIndex((s) => s.id === sessionId);
    if (existingIdx >= 0) {
      sessions[existingIdx] = record;
    } else {
      sessions.unshift(record);
    }

    writeJson(KEYS.SESSIONS, sessions);
    return record;
  }

  function deleteSession(id) {
    const sessions = listSessions().filter((s) => s.id !== id);
    writeJson(KEYS.SESSIONS, sessions);
    return sessions;
  }

  function restoreStarterSessions() {
    const seeded = STARTER_SESSIONS.map((s) => ({
      ...s,
      config: sanitizeConfig(s.config),
      updatedAt: Date.now(),
    }));
    writeJson(KEYS.SESSIONS, seeded);
    return listSessions();
  }

  function loadDraft() {
    const draft = readJson(KEYS.DRAFT, null);
    if (!draft || typeof draft !== 'object') {
      // Default to first starter session for an immediate great experience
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
    listSessions,
    saveSession,
    deleteSession,
    restoreStarterSessions,
    loadDraft,
    saveDraft,
    loadPrefs,
    savePrefs,
  };
}
