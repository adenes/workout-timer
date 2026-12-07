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
import { createStorage } from './storage.js';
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
  wakelockIndicator: document.getElementById('wakelock-indicator'),
  wakelockText: document.getElementById('wakelock-text'),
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
  btnCloseSessions: document.getElementById('btn-close-sessions'),
  sessionsList: document.getElementById('sessions-list'),

  modalSave: document.getElementById('modal-save'),
  btnCloseSave: document.getElementById('btn-close-save'),
  formSaveSession: document.getElementById('form-save-session'),
  inputSessionName: document.getElementById('input-session-name'),
  saveSummaryBox: document.getElementById('save-summary-box'),
  btnSavePrimary: document.getElementById('btn-save-primary'),
  btnSaveAsNew: document.getElementById('btn-save-as-new'),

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
  activeSessionId: initialDraft.activeSessionId,
  config: sanitizeConfig(initialDraft.config),
  // Keep titles cached even if user temporarily reduces rounds count
  roundTitlesCache: [...initialDraft.config.roundTitles],
  prefs: initialPrefs,
  engine: null,
  toastTimer: null,
  pulseTimer: null,
};

audio.setEnabled(state.prefs.soundEnabled);
audio.setCountdownBeeps(state.prefs.countdownBeeps);

const wakeLock = new WakeLockManager(({ active }) => {
  el.wakelockIndicator.classList.toggle('wakelock-indicator--on', active);
  el.wakelockText.textContent = active ? 'Screen On' : 'Auto-Sleep';
});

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
// Rendering — Saved Sessions Modal
// ==========================================================================

function renderSessionsList() {
  state.sessions = storage.listSessions();
  el.sessionsCountBadge.textContent = String(state.sessions.length);

  if (state.sessions.length === 0) {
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

  for (const session of state.sessions) {
    const schedule = buildWorkoutSchedule(session.config);
    const namedCount = session.config.roundTitles.filter((t) => t.trim().length > 0).length;
    const isCurrent = session.id === state.activeSessionId;

    const item = document.createElement('div');
    item.className = `session-item${isCurrent ? ' session-item--active' : ''}`;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'session-item-main';
    mainBtn.setAttribute('aria-label', `Load session ${session.name}`);
    mainBtn.addEventListener('click', () => {
      loadSession(session);
      closeModal(el.modalSessions);
      showToast(`Loaded "${session.name}"`);
    });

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

    if (namedCount > 0 || isCurrent) {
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

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'session-action-btn session-action-btn--play';
    playBtn.setAttribute('aria-label', `Start ${session.name} immediately`);
    playBtn.title = 'Start now';
    playBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11.02-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14z"/></svg>';
    playBtn.addEventListener('click', () => {
      loadSession(session);
      closeModal(el.modalSessions);
      startWorkout();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'session-action-btn session-action-btn--delete';
    delBtn.setAttribute('aria-label', `Delete ${session.name}`);
    delBtn.title = 'Delete session';
    delBtn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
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

    actions.append(playBtn, delBtn);
    item.append(mainBtn, actions);
    fragment.appendChild(item);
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
  if (
    el.modalSessions.hidden &&
    el.modalSave.hidden &&
    el.modalRounds.hidden &&
    el.modalIosInstall.hidden
  ) {
    document.body.style.overflow = '';
  }
}

function openSaveModal() {
  const existing = getActiveSession();
  const schedule = buildWorkoutSchedule(state.config);
  const namedCount = state.config.roundTitles.filter((t) => t.trim().length > 0).length;

  el.inputSessionName.value = existing ? existing.name : '';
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

  const saved = storage.saveSession({
    id: idToUse,
    name,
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
  const { step, nextStep, status } = tickState;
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
  } else {
    el.upNextTitle.textContent = 'Finish Workout';
    el.upNextDuration.textContent = 'Done';
  }

  // Overall workout progress
  el.overallBarFill.style.width = `${(tickState.overallProgress * 100).toFixed(2)}%`;
  el.overallElapsed.textContent = `${formatDuration(Math.floor(tickState.overallElapsedMs / 1000))} elapsed`;
  el.overallRemaining.textContent = `${formatDuration(Math.ceil(tickState.overallRemainingMs / 1000))} left`;

  // Pause UI
  const isPaused = status === 'paused';
  el.pausedTag.hidden = !isPaused;
  el.iconPause.toggleAttribute('hidden', isPaused);
  el.iconPlay.toggleAttribute('hidden', !isPaused);
  el.btnPauseResume.setAttribute('aria-label', isPaused ? 'Resume workout' : 'Pause workout');
}

function pulseCountdown() {
  el.countdownDigits.classList.add('countdown-digits--pulse');
  clearTimeout(state.pulseTimer);
  state.pulseTimer = setTimeout(() => {
    el.countdownDigits.classList.remove('countdown-digits--pulse');
  }, 160);
}

function startWorkout() {
  // Unlock mobile audio & request Screen Wake Lock directly inside user tap
  audio.unlock();
  wakeLock.enable();

  if (state.engine) {
    state.engine.stop();
  }

  const sessionTitle = getCurrentSessionLabel();
  el.workoutSessionTitle.textContent = sessionTitle;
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
      el.completeSessionName.textContent = sessionTitle;
      el.statTotalTime.textContent = formatDuration(summary.totalSeconds);
      el.statRounds.textContent = String(summary.activeCount);
      el.statCycles.textContent = String(summary.cycles);
      setView('complete');
    },
  });

  state.engine.start();
}

function exitWorkout() {
  if (state.engine) {
    state.engine.stop();
    state.engine = null;
  }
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

// Start / Workout / Complete actions
el.btnStartWorkout.addEventListener('click', startWorkout);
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

el.btnCompleteSetup.addEventListener('click', () => setView('setup'));
el.btnCompleteRepeat.addEventListener('click', startWorkout);

// Keyboard shortcuts (desktop convenience)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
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

// Prevent iOS rubber-band scrolling outside scrollable modal sheets
document.addEventListener(
  'touchmove',
  (e) => {
    const scrollable = e.target.closest?.('.sheet-body');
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
