/**
 * Pure workout schedule builder, duration helpers, and drift-free TimerEngine.
 */

export const LIMITS = Object.freeze({
  activeSeconds: { min: 1, max: 3600 },
  restSeconds: { min: 0, max: 3600 },
  rounds: { min: 1, max: 99 },
  cycles: { min: 1, max: 99 },
  prepSeconds: { min: 0, max: 60 },
  cycleRestSeconds: { min: 0, max: 3600 },
});

export const DEFAULT_CONFIG = Object.freeze({
  activeSeconds: 40,
  restSeconds: 20,
  rounds: 4,
  cycles: 3,
  prepSeconds: 5,
  cycleRestSeconds: 60,
  roundTitles: ['', '', '', ''],
});

export function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * Normalize a workout configuration and ensure roundTitles matches rounds count
 * while preserving existing titles if rounds grows/shrinks.
 */
export function sanitizeConfig(raw = {}) {
  const activeSeconds = clamp(
    raw.activeSeconds ?? DEFAULT_CONFIG.activeSeconds,
    LIMITS.activeSeconds.min,
    LIMITS.activeSeconds.max
  );
  const restSeconds = clamp(
    raw.restSeconds ?? DEFAULT_CONFIG.restSeconds,
    LIMITS.restSeconds.min,
    LIMITS.restSeconds.max
  );
  const rounds = clamp(
    raw.rounds ?? DEFAULT_CONFIG.rounds,
    LIMITS.rounds.min,
    LIMITS.rounds.max
  );
  const cycles = clamp(
    raw.cycles ?? DEFAULT_CONFIG.cycles,
    LIMITS.cycles.min,
    LIMITS.cycles.max
  );
  const prepSeconds = clamp(
    raw.prepSeconds ?? DEFAULT_CONFIG.prepSeconds,
    LIMITS.prepSeconds.min,
    LIMITS.prepSeconds.max
  );
  const cycleRestSeconds = clamp(
    raw.cycleRestSeconds ?? DEFAULT_CONFIG.cycleRestSeconds,
    LIMITS.cycleRestSeconds.min,
    LIMITS.cycleRestSeconds.max
  );

  const sourceTitles = Array.isArray(raw.roundTitles) ? raw.roundTitles : [];
  const roundTitles = Array.from({ length: rounds }, (_, i) => {
    const t = sourceTitles[i];
    return typeof t === 'string' ? t.slice(0, 80) : '';
  });

  return {
    activeSeconds,
    restSeconds,
    rounds,
    cycles,
    prepSeconds,
    cycleRestSeconds,
    roundTitles,
  };
}

/**
 * Format seconds as M:SS or H:MM:SS (e.g. 40 -> "0:40", 90 -> "1:30").
 */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${ss}`;
  }
  return `${mins}:${ss}`;
}

/**
 * Format countdown display from milliseconds remaining (ceil to whole seconds).
 * Formats as MM:SS for >= 60s or 00:SS so digits stay balanced inside the ring.
 */
export function formatCountdown(remainingMs) {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parse a user-typed duration string ("45", "1:30", "02:05", "90s", "1m 30s").
 */
export function parseDurationInput(rawText, fallback, min, max) {
  const text = String(rawText ?? '').trim().toLowerCase();
  if (!text) return fallback;

  let seconds = NaN;

  if (text.includes(':')) {
    const parts = text.split(':').map((p) => p.trim());
    if (parts.length === 2 && parts.every((p) => /^\d*$/.test(p))) {
      const m = Number(parts[0] || 0);
      const s = Number(parts[1] || 0);
      seconds = m * 60 + s;
    } else if (parts.length === 3 && parts.every((p) => /^\d*$/.test(p))) {
      const h = Number(parts[0] || 0);
      const m = Number(parts[1] || 0);
      const s = Number(parts[2] || 0);
      seconds = h * 3600 + m * 60 + s;
    }
  } else if (/^\d+\s*m(\s*\d+\s*s?)?$/.test(text)) {
    const match = text.match(/^(\d+)\s*m(?:\s*(\d+)\s*s?)?$/);
    if (match) {
      seconds = Number(match[1]) * 60 + Number(match[2] || 0);
    }
  } else {
    const numeric = text.replace(/s$/, '').trim();
    if (/^\d+$/.test(numeric)) {
      seconds = Number(numeric);
    }
  }

  if (!Number.isFinite(seconds)) return fallback;
  return clamp(seconds, min, max);
}

/**
 * Get the display title for a given 1-based round index.
 */
export function getRoundDisplayTitle(config, roundNumber) {
  const custom = (config.roundTitles?.[roundNumber - 1] ?? '').trim();
  return custom || `Round ${roundNumber}`;
}

/**
 * Build the flat, ordered workout schedule from a configuration.
 */
export function buildWorkoutSchedule(rawConfig) {
  const config = sanitizeConfig(rawConfig);
  const steps = [];
  let offset = 0;

  const pushStep = (step) => {
    steps.push({
      ...step,
      index: steps.length,
      startOffsetSeconds: offset,
    });
    offset += step.duration;
  };

  if (config.prepSeconds > 0) {
    pushStep({
      phase: 'prep',
      label: 'Get Ready',
      title: 'Get Ready',
      duration: config.prepSeconds,
      round: 1,
      totalRounds: config.rounds,
      cycle: 1,
      totalCycles: config.cycles,
    });
  }

  for (let cycle = 1; cycle <= config.cycles; cycle++) {
    for (let round = 1; round <= config.rounds; round++) {
      const roundTitle = getRoundDisplayTitle(config, round);

      pushStep({
        phase: 'active',
        label: 'Active',
        title: roundTitle,
        duration: config.activeSeconds,
        round,
        totalRounds: config.rounds,
        cycle,
        totalCycles: config.cycles,
      });

      const isLastRoundOfWorkout = cycle === config.cycles && round === config.rounds;
      if (isLastRoundOfWorkout) {
        continue;
      }

      const isEndOfCycle = round === config.rounds && cycle < config.cycles;
      if (isEndOfCycle) {
        if (config.cycleRestSeconds > 0) {
          pushStep({
            phase: 'cycle_rest',
            label: 'Cycle Rest',
            title: `Cycle ${cycle} Complete`,
            duration: config.cycleRestSeconds,
            round,
            totalRounds: config.rounds,
            cycle,
            totalCycles: config.cycles,
          });
        }
      } else if (config.restSeconds > 0) {
        pushStep({
          phase: 'rest',
          label: 'Rest',
          title: 'Rest & Recover',
          duration: config.restSeconds,
          round,
          totalRounds: config.rounds,
          cycle,
          totalCycles: config.cycles,
        });
      }
    }
  }

  return {
    config,
    steps,
    totalSeconds: offset,
    activeCount: config.rounds * config.cycles,
  };
}

/**
 * Drift-free workout timer state machine driven by a monotonic clock.
 */
export class TimerEngine {
  constructor(config, callbacks = {}, options = {}) {
    this.schedule = buildWorkoutSchedule(config);
    this.callbacks = callbacks;
    this.now = options.now ?? (() => performance.now());
    this.tickIntervalMs = options.tickIntervalMs ?? 50;

    this.status = 'idle'; // 'idle' | 'running' | 'paused' | 'completed'
    this.stepIndex = 0;
    this.stepRemainingMs = this.schedule.steps[0]?.duration * 1000 || 0;
    this.stepEndTime = null;
    this.lastBeepSecond = null;
    this.intervalId = null;
    this._awaitingInitialStart = false;
  }

  get currentStep() {
    return this.schedule.steps[this.stepIndex] ?? null;
  }

  get nextStepInfo() {
    return this.schedule.steps[this.stepIndex + 1] ?? null;
  }

  /**
   * Load step 0 in a paused, ready-to-start state without starting the clock or playing cues.
   * Calling resume() or togglePause() begins the countdown and emits the initial 'start' cue.
   */
  prepare() {
    if (this.schedule.steps.length === 0) return;
    this._stopLoop();
    this.stepIndex = 0;
    this.stepRemainingMs = this.schedule.steps[0].duration * 1000;
    this.lastBeepSecond = null;
    this.status = 'paused';
    this._awaitingInitialStart = true;
    this._emitTick();
  }

  start() {
    if (this.schedule.steps.length === 0) return;
    this._awaitingInitialStart = false;
    this.stepIndex = 0;
    this._enterStep(0, null, 'start');
    this.status = 'running';
    this.stepEndTime = this.now() + this.stepRemainingMs;
    this._startLoop();
    this._emitTick();
  }

  pause() {
    if (this.status !== 'running') return;
    this.stepRemainingMs = Math.max(0, this.stepEndTime - this.now());
    this.status = 'paused';
    this._stopLoop();
    this._emitTick();
  }

  resume() {
    if (this.status !== 'paused') return;
    if (this._awaitingInitialStart) {
      this._awaitingInitialStart = false;
      this.callbacks.onStepChange?.(this.currentStep, null, 'start');
    }
    this.status = 'running';
    this.stepEndTime = this.now() + this.stepRemainingMs;
    this._startLoop();
    this._emitTick();
  }

  togglePause() {
    if (this.status === 'running') {
      this.pause();
    } else if (this.status === 'paused') {
      this.resume();
    }
  }

  nextStep() {
    if (this.status !== 'running' && this.status !== 'paused') return;
    const prev = this.currentStep;
    if (this.stepIndex + 1 >= this.schedule.steps.length) {
      this._finish();
      return;
    }
    this._enterStep(this.stepIndex + 1, prev, 'skip');
    if (this.status === 'running') {
      this.stepEndTime = this.now() + this.stepRemainingMs;
    }
    this._emitTick();
  }

  prevStep() {
    if (this.status !== 'running' && this.status !== 'paused') return;
    const current = this.currentStep;
    if (!current) return;

    const currentRemaining =
      this.status === 'running'
        ? Math.max(0, this.stepEndTime - this.now())
        : this.stepRemainingMs;
    const elapsedInStep = current.duration * 1000 - currentRemaining;

    // If more than 2 seconds into the current step, restart current step; otherwise go back
    if (elapsedInStep > 2000 || this.stepIndex === 0) {
      this._enterStep(this.stepIndex, current, 'restart');
    } else {
      this._enterStep(this.stepIndex - 1, current, 'previous');
    }

    if (this.status === 'running') {
      this.stepEndTime = this.now() + this.stepRemainingMs;
    }
    this._emitTick();
  }

  stop() {
    this._stopLoop();
    this.status = 'idle';
  }

  /**
   * Public tick method (also callable deterministically in tests).
   */
  tick() {
    if (this.status !== 'running') return;

    const nowMs = this.now();
    let remainingMs = this.stepEndTime - nowMs;

    // Handle step completion (loop safely in case tab slept across a short step)
    while (remainingMs <= 0 && this.status === 'running') {
      const overshootMs = -remainingMs;
      const prev = this.currentStep;

      if (this.stepIndex + 1 >= this.schedule.steps.length) {
        this._finish();
        return;
      }

      this._enterStep(this.stepIndex + 1, prev, 'advance');
      // Carry over minimal overshoot (< 1s) for drift-free accuracy, clamp large background sleeps
      const carryMs = overshootMs < 1000 ? overshootMs : 0;
      this.stepRemainingMs = Math.max(0, this.stepRemainingMs - carryMs);
      this.stepEndTime = nowMs + this.stepRemainingMs;
      remainingMs = this.stepRemainingMs;
    }

    if (this.status !== 'running') return;

    this.stepRemainingMs = Math.max(0, remainingMs);

    // Trigger 3-2-1 warning beeps cleanly without overlapping step-start cues
    const current = this.currentStep;
    if (current) {
      const secsLeft = Math.ceil(this.stepRemainingMs / 1000);
      const elapsedMs = current.duration * 1000 - this.stepRemainingMs;
      if (
        secsLeft >= 1 &&
        secsLeft <= 3 &&
        secsLeft !== this.lastBeepSecond &&
        elapsedMs >= 180
      ) {
        this.lastBeepSecond = secsLeft;
        this.callbacks.onCountdownBeep?.(secsLeft, current);
      }
    }

    this._emitTick();
  }

  getState() {
    const step = this.currentStep;
    const totalMs = this.schedule.totalSeconds * 1000;
    const stepDurationMs = step ? step.duration * 1000 : 0;
    const remainingMs = this.status === 'completed' ? 0 : Math.max(0, this.stepRemainingMs);
    const stepElapsedMs = Math.max(0, stepDurationMs - remainingMs);
    const overallElapsedMs =
      this.status === 'completed'
        ? totalMs
        : Math.min(totalMs, (step ? step.startOffsetSeconds * 1000 : 0) + stepElapsedMs);
    const overallRemainingMs = Math.max(0, totalMs - overallElapsedMs);

    return {
      status: this.status,
      awaitingStart: Boolean(this._awaitingInitialStart),
      step,
      nextStep: this.nextStepInfo,
      stepIndex: this.stepIndex,
      totalSteps: this.schedule.steps.length,
      stepRemainingMs: remainingMs,
      stepDurationMs,
      stepProgress: stepDurationMs > 0 ? Math.min(1, Math.max(0, stepElapsedMs / stepDurationMs)) : 1,
      overallElapsedMs,
      overallRemainingMs,
      overallTotalMs: totalMs,
      overallProgress: totalMs > 0 ? Math.min(1, Math.max(0, overallElapsedMs / totalMs)) : 1,
    };
  }

  _enterStep(index, prevStep, reason) {
    this._awaitingInitialStart = false;
    this.stepIndex = index;
    const next = this.schedule.steps[index];
    this.stepRemainingMs = next ? next.duration * 1000 : 0;
    this.lastBeepSecond = null;
    this.callbacks.onStepChange?.(next, prevStep, reason);
  }

  _finish() {
    this._stopLoop();
    this.status = 'completed';
    this.stepRemainingMs = 0;
    this._emitTick();
    this.callbacks.onComplete?.({
      totalSeconds: this.schedule.totalSeconds,
      rounds: this.schedule.config.rounds,
      cycles: this.schedule.config.cycles,
      activeCount: this.schedule.activeCount,
    });
  }

  _startLoop() {
    this._stopLoop();
    this.intervalId = setInterval(() => this.tick(), this.tickIntervalMs);
  }

  _stopLoop() {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  _emitTick() {
    this.callbacks.onTick?.(this.getState());
  }
}
