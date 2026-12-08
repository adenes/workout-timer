/**
 * Cadence Workout Timer — Main Application Controller
 */

import {
  LIMITS,
  TimerEngine,
  buildWorkoutSchedule,
  clamp,
  formatCountdown,
  formatDuration,
  parseDurationInput,
  sanitizeConfig,
} from './timer-engine.js';
import { createStorage, parseImportPayload } from './storage.js';
import { AudioCuePlayer } from './audio.js';
import { WakeLockManager } from './wake-lock.js';
import { initPWA } from './pwa.js';

const RING_RADIUS = 128;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const storage = createStorage();
const audio = new AudioCuePlayer();

// DOM references
const el = {
  // Views
  viewSetup: document.getElementById('view-setup'),
  viewWorkout: document.getElementById('view-workout'),
  viewComplete: document.getElementById('view-complete'),

  // Setup header & summary
  btnInstallApp: document.getElementById('btn-install-app'),
  btnOpenSessions: document.getElementById('btn-open-sessions'),
  sessionsCountBadge: document.getElementById('sessions-count-badge'),
  btnToggleSoundSetup: document.getElementById('btn-toggle-sound-setup'),
  sessionKicker: document.getElementById('session-kicker'),
  activeSessionName: document.getElementById('active-session-name'),
  totalDurationDisplay: document.getElementById('total-duration-display'),
  totalIntervalsDisplay: document.getElementById('total-intervals-display'),

  // Parameter inputs & displays
  inputActive: document.getElementById('input-active'),
  inputRest: document.getElementById('input-rest'),
  inputRounds: document.getElementById('input-rounds'),
  inputCycles: document.getElementById('input-cycles'),
  valPrep: document.getElementById('val-prep'),
  valCycleRest: document.getElementById('val-cycle-rest'),
  cycleRestCard: document.getElementById('cycle-rest-card'),

  // Round titles modal trigger & sheet
  roundsCard: document.getElementById('rounds-card'),
  btnToggleRounds: document.getElementById('btn-toggle-rounds'),
  roundsStatusPill: document.getElementById('rounds-status-pill'),
  modalRounds: document.getElementById('modal-rounds'),
  btnCloseRounds: document.getElementById('btn-close-rounds'),
  btnRoundsDone: document.getElementById('btn-rounds-done'),
  roundsList: document.getElementById('rounds-list'),
  btnClearRounds: document.getElementById('btn-clear-rounds'),

  // Audio prefs & footer actions
  toggleCountdownBeeps: document.getElementById('toggle-countdown-beeps'),
  btnTestSound: document.getElementById('btn-test-sound'),
  btnOpenSave: document.getElementById('btn-open-save'),
  btnStartWorkout: document.getElementById('btn-start-workout'),

  // Workout view
  btnExitWorkout: document.getElementById('btn-exit-workout'),
  workoutSessionTitle: document.getElementById('workout-session-title'),
  workoutQueueMeta: document.getElementById('workout-queue-meta'),
  btnToggleSoundWorkout: document.getElementById('btn-toggle-sound-workout'),
  phaseBadge: document.getElementById('phase-badge'),
  exerciseHeading: document.getElementById('exercise-heading'),
  ringProgress: document.getElementById('ring-progress'),
  countdownDigits: document.getElementById('countdown-digits'),
  pausedTag: document.getElementById('paused-tag'),
  counterRound: document.getElementById('counter-round'),
  counterCycle: document.getElementById('counter-cycle'),
  upNextTitle: document.getElementById('up-next-title'),
  upNextDuration: document.getElementById('up-next-duration'),
  overallBarFill: document.getElementById('overall-bar-fill'),
  overallElapsed: document.getElementById('overall-elapsed'),
  overallRemaining: document.getElementById('overall-remaining'),
  btnPrevStep: document.getElementById('btn-prev-step'),
  btnPauseResume: document.getElementById('btn-pause-resume'),
  iconPause: document.getElementById('icon-pause'),
  iconPlay: document.getElementById('icon-play'),
  btnNextStep: document.getElementById('btn-next-step'),

  // Complete view
  completeSessionName: document.getElementById('complete-session-name'),
  statTotalTime: document.getElementById('stat-total-time'),
  statRounds: document.getElementById('stat-rounds'),
  statCycles: document.getElementById('stat-cycles'),
  btnCompleteSetup: document.getElementById('btn-complete-setup'),
  btnCompleteRepeat: document.getElementById('btn-complete-repeat'),

  // Modals
  modalSessions: document.getElementById('modal-sessions'),
  btnToggleOrganize: document.getElementById('btn-toggle-organize'),
  btnCloseSessions: document.getElementById('btn-close-sessions'),
  btnNewFolder: document.getElementById('btn-new-folder'),
  btnOpenTransfer: document.getElementById('btn-open-transfer'),
  organizeHint: document.getElementById('organize-hint'),
  formNewFolder: document.getElementById('form-new-folder'),
  inputNewFolderName: document.getElementById('input-new-folder-name'),
  btnCreateFolderCancel: document.getElementById('btn-create-folder-cancel'),
  sessionsList: document.getElementById('sessions-list'),

  modalSave: document.getElementById('modal-save'),
  btnCloseSave: document.getElementById('btn-close-save'),
  formSaveSession: document.getElementById('form-save-session'),
  inputSessionName: document.getElementById('input-session-name'),
  saveFolderGroup: document.getElementById('save-folder-group'),
  selectSessionFolder: document.getElementById('select-session-folder'),
  saveSummaryBox: document.getElementById('save-summary-box'),
  btnSavePrimary: document.getElementById('btn-save-primary'),
  btnSaveAsNew: document.getElementById('btn-save-as-new'),

  modalTransfer: document.getElementById('modal-transfer'),
  btnCloseTransfer: document.getElementById('btn-close-transfer'),
  tabExport: document.getElementById('tab-export'),
  tabImport: document.getElementById('tab-import'),
  panelExport: document.getElementById('panel-export'),
  panelImport: document.getElementById('panel-import'),
  exportSelectionCount: document.getElementById('export-selection-count'),
  btnExportSelectAll: document.getElementById('btn-export-select-all'),
  btnExportSelectNone: document.getElementById('btn-export-select-none'),
  exportSessionsList: document.getElementById('export-sessions-list'),
  btnExportCopy: document.getElementById('btn-export-copy'),
  btnExportDownload: document.getElementById('btn-export-download'),
  importSourceStage: document.getElementById('import-source-stage'),
  inputImportFile: document.getElementById('input-import-file'),
  btnImportPickFile: document.getElementById('btn-import-pick-file'),
  inputImportJson: document.getElementById('input-import-json'),
  importError: document.getElementById('import-error'),
  btnImportParse: document.getElementById('btn-import-parse'),
  importPreviewStage: document.getElementById('import-preview-stage'),
  importSelectionCount: document.getElementById('import-selection-count'),
  btnImportSelectAll: document.getElementById('btn-import-select-all'),
  btnImportSelectNone: document.getElementById('btn-import-select-none'),
  importSessionsList: document.getElementById('import-sessions-list'),
  toggleImportOverwrite: document.getElementById('toggle-import-overwrite'),
  btnImportBack: document.getElementById('btn-import-back'),
  btnImportConfirm: document.getElementById('btn-import-confirm'),

  modalIosInstall: document.getElementById('modal-ios-install'),
  btnCloseIosInstall: document.getElementById('btn-close-ios-install'),
  btnIosInstallDone: document.getElementById('btn-ios-install-done'),

  pwaUpdateBanner: document.getElementById('pwa-update-banner'),
  btnPwaUpdate: document.getElementById('btn-pwa-update'),

  toast: document.getElementById('toast'),
};

// Application state
const initialDraft = storage.loadDraft();
const initialPrefs = storage.loadPrefs();

const state = {
  view: 'setup', // 'setup' | 'workout' | 'complete'
  sessions: storage.listSessions(),
  folders: storage.listFolders(),
  activeSessionId: initialDraft.activeSessionId,
  config: sanitizeConfig(initialDraft.config),
  // Keep titles cached even if user temporarily reduces rounds count
  roundTitlesCache: [...initialDraft.config.roundTitles],
  prefs: initialPrefs,
  organizeMode: false,
  renamingFolderId: null,
  draggingSessionId: null,
  exportSelectedIds: new Set(),
  importParsed: null,
  importSelectedIds: new Set(),
  folderQueue: null,
  engine: null,
  toastTimer: null,
  pulseTimer: null,
};

audio.setEnabled(state.prefs.soundEnabled);
audio.setCountdownBeeps(state.prefs.countdownBeeps);

const wakeLock = new WakeLockManager();

// Initialize SVG ring geometry
el.ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
el.ringProgress.style.strokeDashoffset = '0';

// ==========================================================================
// Helpers
// ==========================================================================

function getActiveSession() {
  if (!state.activeSessionId) return null;
  return state.sessions.find((s) => s.id === state.activeSessionId) ?? null;
}

function getCurrentSessionLabel() {
  const session = getActiveSession();
  return session ? session.name : 'Custom Session';
}

function hasUnsavedChanges() {
  const session = getActiveSession();
  if (!session) return false;
  return JSON.stringify(sanitizeConfig(session.config)) !== JSON.stringify(sanitizeConfig(state.config));
}

function persistDraft() {
  storage.saveDraft({
    activeSessionId: state.activeSessionId,
    config: state.config,
  });
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('toast--visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.classList.remove('toast--visible');
  }, 2400);
}

function setView(viewName) {
  state.view = viewName;
  el.viewSetup.hidden = viewName !== 'setup';
  el.viewWorkout.hidden = viewName !== 'workout';
  el.viewComplete.hidden = viewName !== 'complete';

  if (viewName === 'setup') {
    document.body.setAttribute('data-phase', 'setup');
  } else if (viewName === 'complete') {
    document.body.setAttribute('data-phase', 'complete');
  }
}

// ==========================================================================
// Rendering — Setup View
// ==========================================================================

function renderSoundControls() {
  const on = state.prefs.soundEnabled;
  for (const btn of [el.btnToggleSoundSetup, el.btnToggleSoundWorkout]) {
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('icon-btn--muted', !on);
    btn.querySelector('.icon-sound-on').toggleAttribute('hidden', !on);
    btn.querySelector('.icon-sound-off').toggleAttribute('hidden', on);
  }
  el.toggleCountdownBeeps.checked = state.prefs.countdownBeeps;
}

function renderSetupSummary() {
  const schedule = buildWorkoutSchedule(state.config);
  const activeSession = getActiveSession();

  if (activeSession) {
    el.sessionKicker.textContent = hasUnsavedChanges() ? 'Modified Session' : 'Saved Session';
    el.activeSessionName.textContent = activeSession.name;
  } else {
    el.sessionKicker.textContent = 'Custom Workout';
    el.activeSessionName.textContent = 'Unsaved Session';
  }

  el.totalDurationDisplay.textContent = formatDuration(schedule.totalSeconds);
  const plural = schedule.activeCount === 1 ? 'round' : 'rounds';
  el.totalIntervalsDisplay.textContent = `${schedule.activeCount} active ${plural}`;
  el.sessionsCountBadge.textContent = String(state.sessions.length);
}

function renderSetupValues() {
  const c = state.config;
  el.inputActive.value = formatDuration(c.activeSeconds);
  el.inputRest.value = formatDuration(c.restSeconds);
  el.inputRounds.value = String(c.rounds);
  el.inputCycles.value = String(c.cycles);
  el.valPrep.textContent = formatDuration(c.prepSeconds);
  el.valCycleRest.textContent = c.cycles > 1 ? formatDuration(c.cycleRestSeconds) : '—';
  el.cycleRestCard.classList.toggle('mini-param--inactive', c.cycles <= 1);

  // Update disabled states on boundary steppers
  document.getElementById('btn-active-dec').disabled = c.activeSeconds <= LIMITS.activeSeconds.min;
  document.getElementById('btn-active-inc').disabled = c.activeSeconds >= LIMITS.activeSeconds.max;
  document.getElementById('btn-rest-dec').disabled = c.restSeconds <= LIMITS.restSeconds.min;
  document.getElementById('btn-rest-inc').disabled = c.restSeconds >= LIMITS.restSeconds.max;
  document.getElementById('btn-rounds-dec').disabled = c.rounds <= LIMITS.rounds.min;
  document.getElementById('btn-rounds-inc').disabled = c.rounds >= LIMITS.rounds.max;
  document.getElementById('btn-cycles-dec').disabled = c.cycles <= LIMITS.cycles.min;
  document.getElementById('btn-cycles-inc').disabled = c.cycles >= LIMITS.cycles.max;
  document.getElementById('btn-prep-dec').disabled = c.prepSeconds <= LIMITS.prepSeconds.min;
  document.getElementById('btn-prep-inc').disabled = c.prepSeconds >= LIMITS.prepSeconds.max;
  document.getElementById('btn-cycle-rest-dec').disabled =
    c.cycles <= 1 || c.cycleRestSeconds <= LIMITS.cycleRestSeconds.min;
  document.getElementById('btn-cycle-rest-inc').disabled =
    c.cycles <= 1 || c.cycleRestSeconds >= LIMITS.cycleRestSeconds.max;

  renderSetupSummary();
  renderRoundStatusPill();
}

function renderRoundStatusPill() {
  const filled = state.config.roundTitles.filter((t) => t.trim().length > 0).length;
  const total = state.config.rounds;
  if (filled > 0) {
    el.roundsStatusPill.textContent = `${filled} / ${total} named`;
    el.roundsStatusPill.classList.add('rounds-status-pill--filled');
    el.btnClearRounds.hidden = false;
  } else {
    el.roundsStatusPill.textContent = 'Optional';
    el.roundsStatusPill.classList.remove('rounds-status-pill--filled');
    el.btnClearRounds.hidden = true;
  }
}

function renderRoundTitleInputs() {
  const total = state.config.rounds;
  const fragment = document.createDocumentFragment();

  for (let i = 0; i < total; i++) {
    const row = document.createElement('div');
    row.className = 'round-row';

    const badge = document.createElement('span');
    badge.className = 'round-num';
    badge.textContent = String(i + 1);
    badge.setAttribute('aria-hidden', 'true');

    const input = document.createElement('input');
    input.type = 'text';
    input.id = `round-title-${i + 1}`;
    input.className = 'round-input';
    input.maxLength = 80;
    input.placeholder = `Round ${i + 1} exercise (optional)`;
    input.setAttribute('aria-label', `Round ${i + 1} exercise title`);
    input.value = state.config.roundTitles[i] ?? '';
    input.dataset.roundIndex = String(i);

    input.addEventListener('input', (e) => {
      const idx = Number(e.target.dataset.roundIndex);
      state.config.roundTitles[idx] = e.target.value;
      state.roundTitlesCache[idx] = e.target.value;
      persistDraft();
      renderRoundStatusPill();
      renderSetupSummary();
    });

    row.append(badge, input);
    fragment.appendChild(row);
  }

  el.roundsList.replaceChildren(fragment);
  renderRoundStatusPill();
}

function updateConfigField(field, newValue) {
  const limits = LIMITS[field];
  if (!limits) return;

  const clamped = clamp(newValue, limits.min, limits.max);
  if (state.config[field] === clamped) {
    renderSetupValues();
    return;
  }

  state.config[field] = clamped;

  if (field === 'rounds') {
    // Sync roundTitles with preserved cache
    state.config.roundTitles = Array.from({ length: clamped }, (_, i) => {
      return state.roundTitlesCache[i] ?? '';
    });
    renderRoundTitleInputs();
  }

  persistDraft();
  renderSetupValues();
}

// ==========================================================================
// Rendering — Saved Sessions Modal (Folders, Reorder, Move)
// ==========================================================================

const ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11.02-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14z"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  folder:
    '<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  tray: '<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
  chevron:
    '<svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
};

function setOrganizeMode(active) {
  state.organizeMode = Boolean(active);
  if (!state.organizeMode) {
    state.renamingFolderId = null;
  }
  el.btnToggleOrganize.textContent = state.organizeMode ? 'Done' : 'Organize';
  el.btnToggleOrganize.setAttribute('aria-pressed', String(state.organizeMode));
  el.btnToggleOrganize.classList.toggle('icon-btn--active', state.organizeMode);
  el.organizeHint.hidden = !state.organizeMode;
  renderSessionsList();
}

function getFolderNameById(folderId) {
  if (!folderId) return 'Ungrouped';
  return state.folders.find((f) => f.id === folderId)?.name ?? 'Ungrouped';
}

function moveSessionToFolder(session, targetFolderId, targetIndex = null) {
  const normalizedTarget = targetFolderId || null;
  const changedFolder = session.folderId !== normalizedTarget;
  storage.moveSession(session.id, normalizedTarget, targetIndex);
  if (normalizedTarget && changedFolder) {
    storage.toggleFolderCollapsed(normalizedTarget, false);
  }
  renderSessionsList();
  renderSetupSummary();
  if (changedFolder) {
    showToast(`Moved "${session.name}" to ${getFolderNameById(normalizedTarget)}`);
  }
}

function createSessionItemElement(session, groupSessions, idxInGroup) {
  const schedule = buildWorkoutSchedule(session.config);
  const namedCount = session.config.roundTitles.filter((t) => t.trim().length > 0).length;
  const isCurrent = session.id === state.activeSessionId;

  const item = document.createElement('div');
  item.className = `session-item${isCurrent ? ' session-item--active' : ''}${
    state.organizeMode ? ' session-item--organizing' : ''
  }`;
  item.dataset.sessionId = session.id;
  item.dataset.folderId = session.folderId ?? '';

  // Desktop drag-and-drop support in Organize mode
  if (state.organizeMode) {
    item.draggable = true;
    item.addEventListener('dragstart', (e) => {
      state.draggingSessionId = session.id;
      item.classList.add('session-item--dragging');
      e.dataTransfer?.setData('text/plain', session.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    item.addEventListener('dragend', () => {
      state.draggingSessionId = null;
      item.classList.remove('session-item--dragging');
      el.sessionsList
        .querySelectorAll('.session-item--drop-before, .folder-group--drop-target')
        .forEach((node) => {
          node.classList.remove('session-item--drop-before', 'folder-group--drop-target');
        });
    });
    item.addEventListener('dragover', (e) => {
      if (!state.draggingSessionId || state.draggingSessionId === session.id) return;
      e.preventDefault();
      e.stopPropagation();
      item.classList.add('session-item--drop-before');
    });
    item.addEventListener('dragleave', () => {
      item.classList.remove('session-item--drop-before');
    });
    item.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      item.classList.remove('session-item--drop-before');
      const draggedId = state.draggingSessionId || e.dataTransfer?.getData('text/plain');
      if (!draggedId || draggedId === session.id) return;
      const dragged = state.sessions.find((s) => s.id === draggedId);
      if (!dragged) return;
      moveSessionToFolder(dragged, session.folderId, idxInGroup);
    });
  }

  const topRow = document.createElement('div');
  topRow.className = 'session-item-top';

  const mainBtn = document.createElement(state.organizeMode ? 'div' : 'button');
  mainBtn.className = 'session-item-main';
  if (!state.organizeMode) {
    mainBtn.type = 'button';
    mainBtn.setAttribute('aria-label', `Load session ${session.name}`);
    mainBtn.addEventListener('click', () => {
      loadSession(session);
      closeModal(el.modalSessions);
      showToast(`Loaded "${session.name}"`);
    });
  }

  const nameEl = document.createElement('span');
  nameEl.className = 'session-item-name';
  nameEl.textContent = session.name;

  const specsEl = document.createElement('span');
  specsEl.className = 'session-item-specs';
  specsEl.textContent =
    `${formatDuration(session.config.activeSeconds)} work · ` +
    `${formatDuration(session.config.restSeconds)} rest · ` +
    `${session.config.rounds}×${session.config.cycles} · ` +
    `${formatDuration(schedule.totalSeconds)}`;

  mainBtn.append(nameEl, specsEl);

  if (!state.organizeMode && (namedCount > 0 || isCurrent)) {
    const tagsEl = document.createElement('div');
    tagsEl.className = 'session-item-tags';
    if (isCurrent) {
      const currentTag = document.createElement('span');
      currentTag.className = 'session-tag';
      currentTag.textContent = 'Current';
      tagsEl.appendChild(currentTag);
    }
    if (namedCount > 0) {
      const exTag = document.createElement('span');
      exTag.className = 'session-tag';
      exTag.textContent = `${namedCount} named ${namedCount === 1 ? 'exercise' : 'exercises'}`;
      tagsEl.appendChild(exTag);
    }
    mainBtn.appendChild(tagsEl);
  }

  const actions = document.createElement('div');
  actions.className = 'session-item-actions';

  if (state.organizeMode) {
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'session-action-btn';
    upBtn.setAttribute('aria-label', `Move ${session.name} up`);
    upBtn.title = 'Move up';
    upBtn.disabled = idxInGroup === 0;
    upBtn.innerHTML = ICONS.up;
    upBtn.addEventListener('click', () => {
      storage.reorderSession(session.id, -1);
      renderSessionsList();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'session-action-btn';
    downBtn.setAttribute('aria-label', `Move ${session.name} down`);
    downBtn.title = 'Move down';
    downBtn.disabled = idxInGroup >= groupSessions.length - 1;
    downBtn.innerHTML = ICONS.down;
    downBtn.addEventListener('click', () => {
      storage.reorderSession(session.id, 1);
      renderSessionsList();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'session-action-btn session-action-btn--delete';
    delBtn.setAttribute('aria-label', `Delete ${session.name}`);
    delBtn.title = 'Delete session';
    delBtn.innerHTML = ICONS.trash;
    delBtn.addEventListener('click', () => {
      storage.deleteSession(session.id);
      if (state.activeSessionId === session.id) {
        state.activeSessionId = null;
        persistDraft();
      }
      renderSessionsList();
      renderSetupSummary();
      showToast(`Deleted "${session.name}"`);
    });

    actions.append(upBtn, downBtn, delBtn);
  } else {
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'session-action-btn session-action-btn--play';
    playBtn.setAttribute('aria-label', `Start ${session.name} immediately`);
    playBtn.title = 'Start now';
    playBtn.innerHTML = ICONS.play;
    playBtn.addEventListener('click', () => {
      loadSession(session);
      closeModal(el.modalSessions);
      startWorkout();
    });
    actions.append(playBtn);
  }

  topRow.append(mainBtn, actions);
  item.append(topRow);

  // One-tap mobile-friendly folder move picker when in Organize mode & folders exist
  if (state.organizeMode && state.folders.length > 0) {
    const moveRow = document.createElement('div');
    moveRow.className = 'session-move-row';

    const label = document.createElement('label');
    label.className = 'session-move-label';
    const selectId = `move-folder-${session.id}`;
    label.setAttribute('for', selectId);
    label.textContent = 'Folder';

    const select = document.createElement('select');
    select.id = selectId;
    select.className = 'folder-move-select';
    select.setAttribute('aria-label', `Move ${session.name} to folder`);

    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = 'Ungrouped';
    select.appendChild(rootOpt);

    for (const folder of state.folders) {
      const opt = document.createElement('option');
      opt.value = folder.id;
      opt.textContent = folder.name;
      select.appendChild(opt);
    }

    select.value = session.folderId ?? '';
    select.addEventListener('change', (e) => {
      moveSessionToFolder(session, e.target.value || null);
    });

    moveRow.append(label, select);
    item.append(moveRow);
  }

  return item;
}

function attachFolderDropHandlers(groupEl, targetFolderId) {
  if (!state.organizeMode) return;
  groupEl.addEventListener('dragover', (e) => {
    if (!state.draggingSessionId) return;
    e.preventDefault();
    groupEl.classList.add('folder-group--drop-target');
  });
  groupEl.addEventListener('dragleave', (e) => {
    if (!groupEl.contains(e.relatedTarget)) {
      groupEl.classList.remove('folder-group--drop-target');
    }
  });
  groupEl.addEventListener('drop', (e) => {
    e.preventDefault();
    groupEl.classList.remove('folder-group--drop-target');
    const draggedId = state.draggingSessionId || e.dataTransfer?.getData('text/plain');
    if (!draggedId) return;
    const dragged = state.sessions.find((s) => s.id === draggedId);
    if (!dragged) return;
    moveSessionToFolder(dragged, targetFolderId);
  });
}

function createFolderGroupElement(folder, folderSessions, folderIdx, totalFolders) {
  const group = document.createElement('div');
  group.className = 'folder-group';
  group.dataset.folderId = folder.id;
  group.dataset.collapsed = String(folder.collapsed);
  attachFolderDropHandlers(group, folder.id);

  const header = document.createElement('div');
  header.className = 'folder-header';

  if (state.organizeMode && state.renamingFolderId === folder.id) {
    const renameForm = document.createElement('form');
    renameForm.className = 'inline-folder-form';
    renameForm.style.width = '100%';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input inline-folder-input';
    input.maxLength = 48;
    input.value = folder.name;
    input.setAttribute('aria-label', `Rename folder ${folder.name}`);
    input.required = true;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'inline-form-btn inline-form-btn--primary';
    saveBtn.textContent = 'Save';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'inline-form-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      state.renamingFolderId = null;
      renderSessionsList();
    });

    renameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const nextName = input.value.trim();
      if (!nextName) return;
      storage.renameFolder(folder.id, nextName);
      state.renamingFolderId = null;
      renderSessionsList();
      showToast(`Renamed folder to "${nextName}"`);
    });

    renameForm.append(input, saveBtn, cancelBtn);
    header.appendChild(renameForm);
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  } else {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'folder-toggle-btn';
    toggleBtn.setAttribute('aria-expanded', String(!folder.collapsed));
    toggleBtn.innerHTML = ICONS.folder;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'folder-name';
    nameSpan.textContent = folder.name;

    const countSpan = document.createElement('span');
    countSpan.className = 'badge-count';
    countSpan.textContent = String(folderSessions.length);

    toggleBtn.append(nameSpan, countSpan);
    toggleBtn.insertAdjacentHTML('beforeend', ICONS.chevron);

    toggleBtn.addEventListener('click', () => {
      storage.toggleFolderCollapsed(folder.id);
      renderSessionsList();
    });

    header.appendChild(toggleBtn);

    if (state.organizeMode) {
      const fActions = document.createElement('div');
      fActions.className = 'folder-header-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'session-action-btn';
      upBtn.setAttribute('aria-label', `Move folder ${folder.name} up`);
      upBtn.title = 'Move folder up';
      upBtn.disabled = folderIdx === 0;
      upBtn.innerHTML = ICONS.up;
      upBtn.addEventListener('click', () => {
        storage.reorderFolder(folder.id, -1);
        renderSessionsList();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'session-action-btn';
      downBtn.setAttribute('aria-label', `Move folder ${folder.name} down`);
      downBtn.title = 'Move folder down';
      downBtn.disabled = folderIdx >= totalFolders - 1;
      downBtn.innerHTML = ICONS.down;
      downBtn.addEventListener('click', () => {
        storage.reorderFolder(folder.id, 1);
        renderSessionsList();
      });

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'session-action-btn';
      renameBtn.setAttribute('aria-label', `Rename folder ${folder.name}`);
      renameBtn.title = 'Rename folder';
      renameBtn.innerHTML = ICONS.edit;
      renameBtn.addEventListener('click', () => {
        state.renamingFolderId = folder.id;
        renderSessionsList();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'session-action-btn session-action-btn--delete';
      delBtn.setAttribute('aria-label', `Delete folder ${folder.name}`);
      delBtn.title = 'Delete folder';
      delBtn.innerHTML = ICONS.trash;
      delBtn.addEventListener('click', () => {
        const hadSessions = folderSessions.length > 0;
        storage.deleteFolder(folder.id);
        renderSessionsList();
        showToast(
          hadSessions
            ? `Removed "${folder.name}" (sessions kept in Ungrouped)`
            : `Removed folder "${folder.name}"`
        );
      });

      fActions.append(upBtn, downBtn, renameBtn, delBtn);
      header.appendChild(fActions);
    } else if (folderSessions.length > 0) {
      const playFolderBtn = document.createElement('button');
      playFolderBtn.type = 'button';
      playFolderBtn.className = 'session-action-btn session-action-btn--play';
      playFolderBtn.setAttribute('aria-label', `Play folder ${folder.name}`);
      playFolderBtn.title = `Play folder (${folderSessions.length})`;
      playFolderBtn.innerHTML = ICONS.play;
      playFolderBtn.addEventListener('click', () => {
        startFolderSequence(folder, folderSessions);
      });
      header.appendChild(playFolderBtn);
    }
  }

  group.appendChild(header);

  if (!folder.collapsed) {
    const body = document.createElement('div');
    body.className = 'folder-sessions';

    if (folderSessions.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'folder-empty-hint';
      hint.textContent = state.organizeMode
        ? 'Use Folder picker on a session (or drag here) to move it in'
        : 'Empty folder — tap Organize to move sessions here';
      body.appendChild(hint);
    } else {
      folderSessions.forEach((session, idx) => {
        body.appendChild(createSessionItemElement(session, folderSessions, idx));
      });
    }

    group.appendChild(body);
  }

  return group;
}

function renderSessionsList() {
  state.folders = storage.listFolders();
  state.sessions = storage.listSessions();
  el.sessionsCountBadge.textContent = String(state.sessions.length);

  if (state.sessions.length === 0 && state.folders.length === 0) {
    el.sessionsList.innerHTML = `
      <div class="empty-state">
        <p>No saved workout sessions yet. Configure your intervals and tap <strong>Save</strong> to store presets here.</p>
        <button type="button" id="btn-restore-presets" class="btn btn--secondary" style="height:42px;padding:0 16px;font-size:0.86rem;">
          Restore Starter Presets
        </button>
      </div>
    `;
    document.getElementById('btn-restore-presets')?.addEventListener('click', () => {
      state.sessions = storage.restoreStarterSessions();
      renderSessionsList();
      renderSetupSummary();
      showToast('Starter presets restored');
    });
    return;
  }

  const fragment = document.createDocumentFragment();
  const hasFolders = state.folders.length > 0;

  // Render folders in user-defined order
  state.folders.forEach((folder, idx) => {
    const folderSessions = state.sessions.filter((s) => s.folderId === folder.id);
    fragment.appendChild(
      createFolderGroupElement(folder, folderSessions, idx, state.folders.length)
    );
  });

  // Render ungrouped sessions (root level)
  const ungrouped = state.sessions.filter((s) => s.folderId === null);

  if (hasFolders) {
    if (ungrouped.length > 0 || state.organizeMode) {
      const rootGroup = document.createElement('div');
      rootGroup.className = 'folder-group folder-group--root';
      rootGroup.dataset.folderId = '';
      attachFolderDropHandlers(rootGroup, null);

      const header = document.createElement('div');
      header.className = 'folder-header';

      const labelWrap = document.createElement('div');
      labelWrap.className = 'folder-toggle-btn';
      labelWrap.innerHTML = ICONS.tray;

      const title = document.createElement('span');
      title.className = 'folder-name';
      title.textContent = 'Ungrouped';

      const count = document.createElement('span');
      count.className = 'badge-count';
      count.textContent = String(ungrouped.length);

      labelWrap.append(title, count);
      header.appendChild(labelWrap);
      rootGroup.appendChild(header);

      const body = document.createElement('div');
      body.className = 'folder-sessions';
      if (ungrouped.length === 0) {
        const hint = document.createElement('div');
        hint.className = 'folder-empty-hint';
        hint.textContent = 'Move sessions here to remove them from folders';
        body.appendChild(hint);
      } else {
        ungrouped.forEach((session, idx) => {
          body.appendChild(createSessionItemElement(session, ungrouped, idx));
        });
      }
      rootGroup.appendChild(body);
      fragment.appendChild(rootGroup);
    }
  } else {
    ungrouped.forEach((session, idx) => {
      fragment.appendChild(createSessionItemElement(session, ungrouped, idx));
    });
  }

  el.sessionsList.replaceChildren(fragment);
}

function loadSession(session) {
  state.activeSessionId = session.id;
  state.config = sanitizeConfig(session.config);
  state.roundTitlesCache = [...state.config.roundTitles];
  persistDraft();
  renderSetupValues();
  renderRoundTitleInputs();
}

// ==========================================================================
// Modals
// ==========================================================================

function openModal(modalEl) {
  modalEl.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal(modalEl) {
  modalEl.hidden = true;
  if (modalEl === el.modalSessions) {
    state.organizeMode = false;
    state.renamingFolderId = null;
    el.btnToggleOrganize.textContent = 'Organize';
    el.btnToggleOrganize.setAttribute('aria-pressed', 'false');
    el.btnToggleOrganize.classList.remove('icon-btn--active');
    el.organizeHint.hidden = true;
    el.formNewFolder.hidden = true;
    el.inputNewFolderName.value = '';
  }
  if (
    el.modalSessions.hidden &&
    el.modalSave.hidden &&
    el.modalRounds.hidden &&
    el.modalTransfer.hidden &&
    el.modalIosInstall.hidden
  ) {
    document.body.style.overflow = '';
  }
}

// ==========================================================================
// Import & Export JSON Modal
// ==========================================================================

function renderSessionChecklist({ container, folders, sessions, selectedSet, idPrefix, onChange }) {
  if (sessions.length === 0) {
    container.innerHTML =
      '<div class="empty-state" style="padding:18px 10px;"><p>No sessions available.</p></div>';
    return;
  }

  const fragment = document.createDocumentFragment();
  const hasFolders = folders.length > 0;

  const makeRow = (session) => {
    const schedule = buildWorkoutSchedule(session.config);
    const label = document.createElement('label');
    label.className = 'check-row';
    const cbId = `${idPrefix}-cb-${session.id}`;
    label.setAttribute('for', cbId);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = cbId;
    cb.checked = selectedSet.has(session.id);
    cb.addEventListener('change', () => {
      if (cb.checked) {
        selectedSet.add(session.id);
      } else {
        selectedSet.delete(session.id);
      }
      onChange();
    });

    const info = document.createElement('div');
    info.className = 'check-row-info';

    const name = document.createElement('span');
    name.className = 'check-row-name';
    name.textContent = session.name;

    const specs = document.createElement('span');
    specs.className = 'check-row-specs';
    specs.textContent =
      `${formatDuration(session.config.activeSeconds)} work · ` +
      `${formatDuration(session.config.restSeconds)} rest · ` +
      `${session.config.rounds}×${session.config.cycles} · ` +
      `${formatDuration(schedule.totalSeconds)}`;

    info.append(name, specs);
    label.append(cb, info);
    return label;
  };

  const makeGroup = (title, groupSessions, groupKey) => {
    if (groupSessions.length === 0) return null;
    const groupEl = document.createElement('div');
    groupEl.className = 'check-group';

    const headerLabel = document.createElement('label');
    headerLabel.className = 'check-group-header';
    const groupCbId = `${idPrefix}-grp-${groupKey}`;
    headerLabel.setAttribute('for', groupCbId);

    const groupCb = document.createElement('input');
    groupCb.type = 'checkbox';
    groupCb.id = groupCbId;
    const selectedInGroup = groupSessions.filter((s) => selectedSet.has(s.id)).length;
    groupCb.checked = selectedInGroup === groupSessions.length;
    groupCb.indeterminate = selectedInGroup > 0 && selectedInGroup < groupSessions.length;

    groupCb.addEventListener('change', () => {
      for (const s of groupSessions) {
        if (groupCb.checked) {
          selectedSet.add(s.id);
        } else {
          selectedSet.delete(s.id);
        }
      }
      onChange();
    });

    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    const countSpan = document.createElement('span');
    countSpan.className = 'badge-count';
    countSpan.textContent = String(groupSessions.length);

    headerLabel.append(groupCb, titleSpan, countSpan);
    groupEl.appendChild(headerLabel);

    for (const session of groupSessions) {
      groupEl.appendChild(makeRow(session));
    }
    return groupEl;
  };

  if (hasFolders) {
    for (const folder of folders) {
      const groupSessions = sessions.filter((s) => s.folderId === folder.id);
      const groupEl = makeGroup(folder.name, groupSessions, folder.id);
      if (groupEl) fragment.appendChild(groupEl);
    }
    const ungrouped = sessions.filter((s) => !s.folderId);
    const rootEl = makeGroup('Ungrouped', ungrouped, 'root');
    if (rootEl) fragment.appendChild(rootEl);
  } else {
    for (const session of sessions) {
      fragment.appendChild(makeRow(session));
    }
  }

  container.replaceChildren(fragment);
}

function setTransferTab(tab) {
  const isExport = tab === 'export';
  el.tabExport.classList.toggle('segmented-tab--active', isExport);
  el.tabImport.classList.toggle('segmented-tab--active', !isExport);
  el.tabExport.setAttribute('aria-selected', String(isExport));
  el.tabImport.setAttribute('aria-selected', String(!isExport));
  el.panelExport.hidden = !isExport;
  el.panelImport.hidden = isExport;
}

function renderExportChecklist() {
  state.folders = storage.listFolders();
  state.sessions = storage.listSessions();

  // Keep only IDs that still exist
  const existingIds = new Set(state.sessions.map((s) => s.id));
  for (const id of [...state.exportSelectedIds]) {
    if (!existingIds.has(id)) state.exportSelectedIds.delete(id);
  }

  const count = state.exportSelectedIds.size;
  const total = state.sessions.length;
  el.exportSelectionCount.textContent = `${count} of ${total} selected`;
  el.btnExportCopy.disabled = count === 0;
  el.btnExportDownload.disabled = count === 0;

  renderSessionChecklist({
    container: el.exportSessionsList,
    folders: state.folders,
    sessions: state.sessions,
    selectedSet: state.exportSelectedIds,
    idPrefix: 'export',
    onChange: renderExportChecklist,
  });
}

function resetImportPanel() {
  state.importParsed = null;
  state.importSelectedIds = new Set();
  el.inputImportFile.value = '';
  el.inputImportJson.value = '';
  el.importError.hidden = true;
  el.importError.textContent = '';
  el.toggleImportOverwrite.checked = false;
  el.importSourceStage.hidden = false;
  el.importPreviewStage.hidden = true;
}

function renderImportChecklist() {
  if (!state.importParsed) return;
  const { folders, sessions } = state.importParsed;
  const count = state.importSelectedIds.size;
  const total = sessions.length;

  el.importSelectionCount.textContent = `${count} of ${total} selected`;
  el.btnImportConfirm.disabled = count === 0;
  el.btnImportConfirm.textContent = count > 0 ? `Import (${count})` : 'Import';

  renderSessionChecklist({
    container: el.importSessionsList,
    folders,
    sessions,
    selectedSet: state.importSelectedIds,
    idPrefix: 'import',
    onChange: renderImportChecklist,
  });
}

function loadImportText(rawText) {
  el.importError.hidden = true;
  el.importError.textContent = '';
  try {
    const parsed = parseImportPayload(rawText);
    state.importParsed = parsed;
    state.importSelectedIds = new Set(parsed.sessions.map((s) => s.id));
    el.importSourceStage.hidden = true;
    el.importPreviewStage.hidden = false;
    renderImportChecklist();
  } catch (err) {
    el.importError.textContent = err?.message || 'Could not parse JSON.';
    el.importError.hidden = false;
  }
}

function openTransferModal(initialTab = 'export') {
  state.folders = storage.listFolders();
  state.sessions = storage.listSessions();
  state.exportSelectedIds = new Set(state.sessions.map((s) => s.id));
  renderExportChecklist();
  resetImportPanel();
  setTransferTab(initialTab);
  openModal(el.modalTransfer);
}

function getSelectedExportJson() {
  const payload = storage.exportData([...state.exportSelectedIds]);
  return JSON.stringify(payload, null, 2);
}

function downloadJsonFile(jsonText, filename) {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
  document.body.appendChild(ta);
  ta.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  ta.remove();
  return copied;
}

function openSaveModal() {
  state.folders = storage.listFolders();
  const existing = getActiveSession();
  const schedule = buildWorkoutSchedule(state.config);
  const namedCount = state.config.roundTitles.filter((t) => t.trim().length > 0).length;

  el.inputSessionName.value = existing ? existing.name : '';

  if (state.folders.length > 0) {
    el.saveFolderGroup.hidden = false;
    el.selectSessionFolder.replaceChildren();
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'Ungrouped';
    el.selectSessionFolder.appendChild(noneOpt);
    for (const folder of state.folders) {
      const opt = document.createElement('option');
      opt.value = folder.id;
      opt.textContent = folder.name;
      el.selectSessionFolder.appendChild(opt);
    }
    el.selectSessionFolder.value = existing?.folderId ?? '';
  } else {
    el.saveFolderGroup.hidden = true;
  }

  el.saveSummaryBox.textContent =
    `${formatDuration(state.config.activeSeconds)} active · ` +
    `${formatDuration(state.config.restSeconds)} rest · ` +
    `${state.config.rounds} rounds × ${state.config.cycles} cycles · ` +
    `${formatDuration(schedule.totalSeconds)} total` +
    (namedCount > 0 ? ` · ${namedCount} named exercises` : '');

  if (existing) {
    el.btnSavePrimary.textContent = 'Update Session';
    el.btnSaveAsNew.hidden = false;
  } else {
    el.btnSavePrimary.textContent = 'Save Session';
    el.btnSaveAsNew.hidden = true;
  }

  openModal(el.modalSave);
  requestAnimationFrame(() => {
    el.inputSessionName.focus();
    el.inputSessionName.select();
  });
}

function handleSaveSession({ asNew = false } = {}) {
  const name = el.inputSessionName.value.trim();
  if (!name) {
    el.inputSessionName.focus();
    return;
  }

  const existing = getActiveSession();
  const idToUse = !asNew && existing ? existing.id : undefined;
  const folderId =
    state.folders.length > 0 ? el.selectSessionFolder.value || null : existing?.folderId ?? null;

  const saved = storage.saveSession({
    id: idToUse,
    name,
    folderId,
    config: state.config,
  });

  state.sessions = storage.listSessions();
  state.activeSessionId = saved.id;
  persistDraft();
  renderSetupSummary();
  closeModal(el.modalSave);
  showToast(idToUse ? `Updated "${saved.name}"` : `Saved "${saved.name}"`);
}

// ==========================================================================
// Active Workout Lifecycle
// ==========================================================================

function renderWorkoutTick(tickState) {
  const { step, nextStep, status, awaitingStart } = tickState;
  if (!step) return;

  document.body.setAttribute('data-phase', step.phase);
  el.phaseBadge.textContent = step.label;
  el.exerciseHeading.textContent = step.title;
  el.countdownDigits.textContent = formatCountdown(tickState.stepRemainingMs);

  // Update circular progress ring (depletes smoothly toward 0)
  const offset = RING_CIRCUMFERENCE * tickState.stepProgress;
  el.ringProgress.style.strokeDashoffset = `${offset}`;

  el.counterRound.textContent = `Round ${step.round} / ${step.totalRounds}`;
  el.counterCycle.textContent = `Cycle ${step.cycle} / ${step.totalCycles}`;

  if (nextStep) {
    el.upNextTitle.textContent =
      nextStep.phase === 'active' ? nextStep.title : nextStep.label;
    el.upNextDuration.textContent = formatDuration(nextStep.duration);
  } else if (
    state.folderQueue &&
    state.folderQueue.currentIndex + 1 < state.folderQueue.sessions.length
  ) {
    const nextQueued = state.folderQueue.sessions[state.folderQueue.currentIndex + 1];
    const nextSched = buildWorkoutSchedule(nextQueued.config);
    el.upNextTitle.textContent = `Next: ${nextQueued.name}`;
    el.upNextDuration.textContent = formatDuration(nextSched.totalSeconds);
  } else {
    el.upNextTitle.textContent = 'Finish Workout';
    el.upNextDuration.textContent = 'Done';
  }

  // Overall workout progress
  el.overallBarFill.style.width = `${(tickState.overallProgress * 100).toFixed(2)}%`;
  el.overallElapsed.textContent = `${formatDuration(Math.floor(tickState.overallElapsedMs / 1000))} elapsed`;
  el.overallRemaining.textContent = `${formatDuration(Math.ceil(tickState.overallRemainingMs / 1000))} left`;

  // Pause / Ready UI
  const isPaused = status === 'paused';
  el.pausedTag.hidden = !isPaused;
  el.pausedTag.textContent = awaitingStart ? 'Ready' : 'Paused';
  el.pausedTag.classList.toggle('paused-tag--ready', Boolean(awaitingStart));
  el.iconPause.toggleAttribute('hidden', isPaused);
  el.iconPlay.toggleAttribute('hidden', !isPaused);
  el.btnPauseResume.setAttribute(
    'aria-label',
    isPaused ? (awaitingStart ? 'Start workout' : 'Resume workout') : 'Pause workout'
  );
}

function pulseCountdown() {
  el.countdownDigits.classList.add('countdown-digits--pulse');
  clearTimeout(state.pulseTimer);
  state.pulseTimer = setTimeout(() => {
    el.countdownDigits.classList.remove('countdown-digits--pulse');
  }, 160);
}

function startFolderSequence(folder, folderSessions) {
  if (!folderSessions || folderSessions.length === 0) return;

  state.folderQueue = {
    folderId: folder.id,
    folderName: folder.name,
    sessions: folderSessions.map((s) => ({
      ...s,
      config: sanitizeConfig(s.config),
    })),
    currentIndex: 0,
    completedStats: { totalSeconds: 0, activeCount: 0, cycles: 0 },
  };

  loadSession(state.folderQueue.sessions[0]);
  closeModal(el.modalSessions);
  startWorkout({ autoStart: true, preserveQueue: true });
}

function startWorkout(options = {}) {
  const autoStart = options?.autoStart !== false;
  const preserveQueue = options?.preserveQueue === true;

  if (!preserveQueue) {
    state.folderQueue = null;
  }

  if (autoStart) {
    // Unlock mobile audio & request Screen Wake Lock directly inside user tap
    audio.unlock();
    wakeLock.enable();
  } else {
    wakeLock.disable();
  }

  if (state.engine) {
    state.engine.stop();
  }

  const sessionTitle = getCurrentSessionLabel();
  el.workoutSessionTitle.textContent = sessionTitle;

  if (state.folderQueue) {
    const q = state.folderQueue;
    el.workoutQueueMeta.textContent = `${q.folderName} · ${q.currentIndex + 1} / ${q.sessions.length}`;
    el.workoutQueueMeta.hidden = false;
  } else {
    el.workoutQueueMeta.textContent = '';
    el.workoutQueueMeta.hidden = true;
  }

  setView('workout');

  state.engine = new TimerEngine(state.config, {
    onTick: (tickState) => {
      renderWorkoutTick(tickState);
    },
    onStepChange: (step, _prevStep, reason) => {
      if (!step) return;
      if (reason === 'start') {
        if (step.phase === 'active') {
          audio.play('start_active');
        } else {
          audio.play('tick');
        }
        return;
      }

      if (reason === 'advance') {
        // Countdown finished — play distinct audible notification for the new phase
        if (step.phase === 'active') {
          audio.play('start_active');
        } else if (step.phase === 'rest') {
          audio.play('start_rest');
        } else if (step.phase === 'cycle_rest') {
          audio.play('start_cycle_rest');
        }
      }
    },
    onCountdownBeep: () => {
      audio.play('tick');
      pulseCountdown();
    },
    onComplete: (summary) => {
      audio.play('complete');
      wakeLock.disable();

      if (state.folderQueue) {
        const q = state.folderQueue;
        q.completedStats.totalSeconds += summary.totalSeconds;
        q.completedStats.activeCount += summary.activeCount;
        q.completedStats.cycles += summary.cycles;

        if (q.currentIndex + 1 < q.sessions.length) {
          q.currentIndex += 1;
          const nextSession = q.sessions[q.currentIndex];
          loadSession(nextSession);
          startWorkout({ autoStart: false, preserveQueue: true });
          showToast(`Next up: "${nextSession.name}" — tap Play to start`);
          return;
        }

        el.completeSessionName.textContent = `${q.folderName} · ${q.sessions.length} ${
          q.sessions.length === 1 ? 'session' : 'sessions'
        }`;
        el.statTotalTime.textContent = formatDuration(q.completedStats.totalSeconds);
        el.statRounds.textContent = String(q.completedStats.activeCount);
        el.statCycles.textContent = String(q.completedStats.cycles);
        setView('complete');
        return;
      }

      el.completeSessionName.textContent = sessionTitle;
      el.statTotalTime.textContent = formatDuration(summary.totalSeconds);
      el.statRounds.textContent = String(summary.activeCount);
      el.statCycles.textContent = String(summary.cycles);
      setView('complete');
    },
  });

  if (autoStart) {
    state.engine.start();
  } else {
    state.engine.prepare();
  }
}

function exitWorkout() {
  if (state.engine) {
    state.engine.stop();
    state.engine = null;
  }
  state.folderQueue = null;
  wakeLock.disable();
  setView('setup');
}

// ==========================================================================
// Event Wiring
// ==========================================================================

function bindStepperButtons() {
  const buttons = document.querySelectorAll('[data-field][data-delta]');

  buttons.forEach((btn) => {
    const field = btn.dataset.field;
    const delta = Number(btn.dataset.delta);

    let holdTimeout = null;
    let holdInterval = null;
    let didRepeat = false;

    const applyStep = () => {
      if (btn.disabled) return;
      updateConfigField(field, state.config[field] + delta);
    };

    const clearHold = () => {
      clearTimeout(holdTimeout);
      clearInterval(holdInterval);
      holdTimeout = null;
      holdInterval = null;
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      didRepeat = false;
      clearHold();
      holdTimeout = setTimeout(() => {
        didRepeat = true;
        applyStep();
        holdInterval = setInterval(applyStep, 95);
      }, 420);
    });

    btn.addEventListener('pointerup', clearHold);
    btn.addEventListener('pointercancel', clearHold);
    btn.addEventListener('pointerleave', clearHold);

    btn.addEventListener('click', () => {
      if (didRepeat) {
        didRepeat = false;
        return;
      }
      applyStep();
    });
  });
}

function bindDirectNumericInputs() {
  const bindDurationField = (inputEl, field) => {
    const commit = () => {
      const limits = LIMITS[field];
      const parsed = parseDurationInput(inputEl.value, state.config[field], limits.min, limits.max);
      updateConfigField(field, parsed);
    };

    inputEl.addEventListener('focus', () => inputEl.select());
    inputEl.addEventListener('blur', commit);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        commit();
        inputEl.blur();
      }
    });
  };

  const bindCountField = (inputEl, field) => {
    const commit = () => {
      const limits = LIMITS[field];
      const cleaned = inputEl.value.replace(/[^\d]/g, '');
      const parsed = cleaned ? clamp(Number(cleaned), limits.min, limits.max) : state.config[field];
      updateConfigField(field, parsed);
    };

    inputEl.addEventListener('focus', () => inputEl.select());
    inputEl.addEventListener('blur', commit);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        commit();
        inputEl.blur();
      }
    });
  };

  bindDurationField(el.inputActive, 'activeSeconds');
  bindDurationField(el.inputRest, 'restSeconds');
  bindCountField(el.inputRounds, 'rounds');
  bindCountField(el.inputCycles, 'cycles');
}

function toggleSound() {
  state.prefs.soundEnabled = !state.prefs.soundEnabled;
  audio.setEnabled(state.prefs.soundEnabled);
  storage.savePrefs(state.prefs);
  renderSoundControls();
  if (state.prefs.soundEnabled) {
    audio.unlock();
    audio.play('tick');
    showToast('Sound enabled');
  } else {
    showToast('Sound muted');
  }
}

// Header & sound buttons
el.btnToggleSoundSetup.addEventListener('click', toggleSound);
el.btnToggleSoundWorkout.addEventListener('click', toggleSound);

el.toggleCountdownBeeps.addEventListener('change', (e) => {
  state.prefs.countdownBeeps = e.target.checked;
  audio.setCountdownBeeps(state.prefs.countdownBeeps);
  storage.savePrefs(state.prefs);
});

el.btnTestSound.addEventListener('click', () => {
  if (!state.prefs.soundEnabled) {
    state.prefs.soundEnabled = true;
    audio.setEnabled(true);
    storage.savePrefs(state.prefs);
    renderSoundControls();
  }
  audio.unlock();
  audio.play('start_active');
});

// Round Exercises bottom sheet
el.btnToggleRounds.addEventListener('click', () => {
  renderRoundTitleInputs();
  openModal(el.modalRounds);
});
el.btnCloseRounds.addEventListener('click', () => closeModal(el.modalRounds));
el.btnRoundsDone.addEventListener('click', () => closeModal(el.modalRounds));
el.modalRounds.addEventListener('click', (e) => {
  if (e.target === el.modalRounds) closeModal(el.modalRounds);
});

el.btnClearRounds.addEventListener('click', () => {
  state.config.roundTitles = Array.from({ length: state.config.rounds }, () => '');
  state.roundTitlesCache = [];
  persistDraft();
  renderRoundTitleInputs();
  renderSetupSummary();
  showToast('Round titles cleared');
});

// Saved Sessions modal
el.btnOpenSessions.addEventListener('click', () => {
  renderSessionsList();
  openModal(el.modalSessions);
});
el.btnToggleOrganize.addEventListener('click', () => {
  setOrganizeMode(!state.organizeMode);
});
el.btnNewFolder.addEventListener('click', () => {
  const willShow = el.formNewFolder.hidden;
  el.formNewFolder.hidden = !willShow;
  if (willShow) {
    el.inputNewFolderName.value = '';
    requestAnimationFrame(() => el.inputNewFolderName.focus());
  }
});
el.btnCreateFolderCancel.addEventListener('click', () => {
  el.formNewFolder.hidden = true;
  el.inputNewFolderName.value = '';
});
el.formNewFolder.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = el.inputNewFolderName.value.trim();
  if (!name) return;
  const folder = storage.createFolder(name);
  el.formNewFolder.hidden = true;
  el.inputNewFolderName.value = '';
  renderSessionsList();
  showToast(`Created folder "${folder.name}"`);
});
el.btnCloseSessions.addEventListener('click', () => closeModal(el.modalSessions));
el.modalSessions.addEventListener('click', (e) => {
  if (e.target === el.modalSessions) closeModal(el.modalSessions);
});

// Save Session modal
el.btnOpenSave.addEventListener('click', openSaveModal);
el.btnCloseSave.addEventListener('click', () => closeModal(el.modalSave));
el.modalSave.addEventListener('click', (e) => {
  if (e.target === el.modalSave) closeModal(el.modalSave);
});
el.formSaveSession.addEventListener('submit', (e) => {
  e.preventDefault();
  handleSaveSession({ asNew: false });
});
el.btnSaveAsNew.addEventListener('click', () => {
  handleSaveSession({ asNew: true });
});

// Import & Export modal
el.btnOpenTransfer.addEventListener('click', () => {
  openTransferModal('export');
});
el.btnCloseTransfer.addEventListener('click', () => closeModal(el.modalTransfer));
el.modalTransfer.addEventListener('click', (e) => {
  if (e.target === el.modalTransfer) closeModal(el.modalTransfer);
});
el.tabExport.addEventListener('click', () => setTransferTab('export'));
el.tabImport.addEventListener('click', () => setTransferTab('import'));

el.btnExportSelectAll.addEventListener('click', () => {
  state.exportSelectedIds = new Set(state.sessions.map((s) => s.id));
  renderExportChecklist();
});
el.btnExportSelectNone.addEventListener('click', () => {
  state.exportSelectedIds = new Set();
  renderExportChecklist();
});
el.btnExportCopy.addEventListener('click', async () => {
  if (state.exportSelectedIds.size === 0) return;
  const jsonText = getSelectedExportJson();
  const ok = await copyTextToClipboard(jsonText);
  const count = state.exportSelectedIds.size;
  showToast(
    ok
      ? `Copied ${count} ${count === 1 ? 'session' : 'sessions'} as JSON`
      : 'Could not copy to clipboard'
  );
});
el.btnExportDownload.addEventListener('click', () => {
  if (state.exportSelectedIds.size === 0) return;
  const jsonText = getSelectedExportJson();
  const stamp = new Date().toISOString().slice(0, 10);
  downloadJsonFile(jsonText, `cadence-workouts-${stamp}.json`);
  const count = state.exportSelectedIds.size;
  showToast(`Exported ${count} ${count === 1 ? 'session' : 'sessions'}`);
});

el.btnImportPickFile.addEventListener('click', () => {
  el.inputImportFile.click();
});
el.inputImportFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    el.inputImportJson.value = text;
    loadImportText(text);
  } catch {
    el.importError.textContent = 'Could not read the selected file.';
    el.importError.hidden = false;
  }
});
el.btnImportParse.addEventListener('click', () => {
  loadImportText(el.inputImportJson.value);
});
el.btnImportSelectAll.addEventListener('click', () => {
  if (!state.importParsed) return;
  state.importSelectedIds = new Set(state.importParsed.sessions.map((s) => s.id));
  renderImportChecklist();
});
el.btnImportSelectNone.addEventListener('click', () => {
  state.importSelectedIds = new Set();
  renderImportChecklist();
});
el.btnImportBack.addEventListener('click', () => {
  el.importSourceStage.hidden = false;
  el.importPreviewStage.hidden = true;
});
el.btnImportConfirm.addEventListener('click', () => {
  if (!state.importParsed || state.importSelectedIds.size === 0) return;
  const result = storage.importData(state.importParsed, {
    selectedIds: [...state.importSelectedIds],
    overwriteExisting: el.toggleImportOverwrite.checked,
  });
  renderSessionsList();
  renderSetupSummary();
  closeModal(el.modalTransfer);
  const n = result.importedCount;
  showToast(`Imported ${n} ${n === 1 ? 'session' : 'sessions'}`);
});

// Start / Workout / Complete actions
el.btnStartWorkout.addEventListener('click', () => startWorkout());
el.btnExitWorkout.addEventListener('click', exitWorkout);
el.btnPauseResume.addEventListener('click', () => {
  audio.unlock();
  if (state.engine?.status === 'paused') {
    wakeLock.enable();
  }
  state.engine?.togglePause();
});
el.btnPrevStep.addEventListener('click', () => state.engine?.prevStep());
el.btnNextStep.addEventListener('click', () => state.engine?.nextStep());

el.btnCompleteSetup.addEventListener('click', () => {
  state.folderQueue = null;
  setView('setup');
});
el.btnCompleteRepeat.addEventListener('click', () => {
  if (state.folderQueue) {
    const q = state.folderQueue;
    startFolderSequence({ id: q.folderId, name: q.folderName }, q.sessions);
  } else {
    startWorkout();
  }
});

// Keyboard shortcuts (desktop convenience)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!el.modalTransfer.hidden) {
      closeModal(el.modalTransfer);
      return;
    }
    if (!el.modalSave.hidden) closeModal(el.modalSave);
    if (!el.modalSessions.hidden) closeModal(el.modalSessions);
    if (!el.modalRounds.hidden) closeModal(el.modalRounds);
    if (!el.modalIosInstall.hidden) closeModal(el.modalIosInstall);
    return;
  }

  // Ignore shortcuts when typing in an input
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (state.view === 'workout' && state.engine) {
    if (e.code === 'Space') {
      e.preventDefault();
      state.engine.togglePause();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      state.engine.nextStep();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      state.engine.prevStep();
    } else if (e.key.toLowerCase() === 'm') {
      toggleSound();
    }
  }
});

// Progressive Web App (install prompt, offline service worker, update banner)
const pwa = initPWA({
  onInstallAvailable: () => {
    el.btnInstallApp.hidden = false;
  },
  onInstalled: () => {
    el.btnInstallApp.hidden = true;
    closeModal(el.modalIosInstall);
    showToast('Cadence installed');
  },
  onUpdateAvailable: () => {
    el.pwaUpdateBanner.hidden = false;
  },
  onOfflineChange: (offline) => {
    if (offline) {
      showToast('Offline mode — timer ready');
    }
  },
});

document.body.classList.toggle('is-standalone', pwa.isStandalone);

el.btnInstallApp.addEventListener('click', async () => {
  const result = await pwa.promptInstall();
  if (result.outcome === 'ios-guide') {
    openModal(el.modalIosInstall);
  } else if (result.outcome === 'accepted') {
    el.btnInstallApp.hidden = true;
  }
});

el.btnCloseIosInstall.addEventListener('click', () => closeModal(el.modalIosInstall));
el.btnIosInstallDone.addEventListener('click', () => closeModal(el.modalIosInstall));
el.modalIosInstall.addEventListener('click', (e) => {
  if (e.target === el.modalIosInstall) closeModal(el.modalIosInstall);
});

el.btnPwaUpdate.addEventListener('click', () => {
  el.pwaUpdateBanner.hidden = true;
  pwa.applyUpdate();
});

// Prevent iOS rubber-band scrolling outside scrollable modal sheets/lists
document.addEventListener(
  'touchmove',
  (e) => {
    const scrollable = e.target.closest?.('.sheet-body, .transfer-checklist, .json-textarea');
    if (!scrollable || scrollable.scrollHeight <= scrollable.clientHeight) {
      e.preventDefault();
    }
  },
  { passive: false }
);

// Reset any visual viewport offset left behind by iOS keyboard dismissal
document.addEventListener('focusout', (e) => {
  if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') {
    window.scrollTo(0, 0);
  }
});

// Initial render
bindStepperButtons();
bindDirectNumericInputs();
renderSoundControls();
renderSetupValues();
renderRoundTitleInputs();
setView('setup');
