import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TimerEngine,
  buildWorkoutSchedule,
  formatCountdown,
  formatDuration,
  parseDurationInput,
  sanitizeConfig,
} from '../js/timer-engine.js';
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

describe('duration formatting and parsing', () => {
  it('formats durations cleanly', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(5), '0:05');
    assert.equal(formatDuration(40), '0:40');
    assert.equal(formatDuration(90), '1:30');
    assert.equal(formatDuration(3665), '1:01:05');
  });

  it('formats countdown ms with ceiling to whole seconds', () => {
    assert.equal(formatCountdown(5000), '00:05');
    assert.equal(formatCountdown(4001), '00:05');
    assert.equal(formatCountdown(4000), '00:04');
    assert.equal(formatCountdown(10), '00:01');
    assert.equal(formatCountdown(0), '00:00');
  });

  it('parses direct duration inputs in multiple formats', () => {
    assert.equal(parseDurationInput('45', 30, 1, 3600), 45);
    assert.equal(parseDurationInput('1:30', 30, 1, 3600), 90);
    assert.equal(parseDurationInput('2m 15s', 30, 1, 3600), 135);
    assert.equal(parseDurationInput('0:00', 30, 0, 3600), 0);
    assert.equal(parseDurationInput('0:00', 30, 1, 3600), 1);
    assert.equal(parseDurationInput('invalid', 30, 1, 3600), 30);
  });
});

describe('buildWorkoutSchedule', () => {
  it('builds prep, active, rest, and cycle_rest steps without trailing rest', () => {
    const schedule = buildWorkoutSchedule({
      prepSeconds: 5,
      activeSeconds: 30,
      restSeconds: 10,
      rounds: 2,
      cycles: 2,
      cycleRestSeconds: 45,
      roundTitles: ['Push-ups', 'Squats'],
    });

    const phases = schedule.steps.map((s) => `${s.phase}:${s.duration}:${s.title}`);
    assert.deepEqual(phases, [
      'prep:5:Get Ready',
      'active:30:Push-ups',
      'rest:10:Rest & Recover',
      'active:30:Squats',
      'cycle_rest:45:Cycle 1 Complete',
      'active:30:Push-ups',
      'rest:10:Rest & Recover',
      'active:30:Squats',
    ]);
    assert.equal(schedule.totalSeconds, 5 + 30 + 10 + 30 + 45 + 30 + 10 + 30);
    assert.equal(schedule.activeCount, 4);
  });

  it('omits prep, rest, and cycle_rest when configured to 0', () => {
    const schedule = buildWorkoutSchedule({
      prepSeconds: 0,
      activeSeconds: 20,
      restSeconds: 0,
      rounds: 2,
      cycles: 2,
      cycleRestSeconds: 0,
      roundTitles: [],
    });

    assert.equal(schedule.steps.length, 4);
    assert.deepEqual(
      schedule.steps.map((s) => `${s.phase}:${s.title}:c${s.cycle}r${s.round}`),
      [
        'active:Round 1:c1r1',
        'active:Round 2:c1r2',
        'active:Round 1:c2r1',
        'active:Round 2:c2r2',
      ]
    );
    assert.equal(schedule.totalSeconds, 80);
  });

  it('preserves existing round titles when sanitizing', () => {
    const cfg = sanitizeConfig({
      rounds: 3,
      roundTitles: ['Burpees', 'Plank'],
    });
    assert.deepEqual(cfg.roundTitles, ['Burpees', 'Plank', '']);
  });
});

describe('TimerEngine', () => {
  it('advances deterministically through all steps, emits 3-2-1 beeps, and completes', () => {
    let clock = 1000;
    const events = [];

    const engine = new TimerEngine(
      {
        prepSeconds: 3,
        activeSeconds: 5,
        restSeconds: 2,
        rounds: 2,
        cycles: 1,
        cycleRestSeconds: 0,
        roundTitles: ['Jump Rope', 'Plank'],
      },
      {
        onStepChange: (step, _prev, reason) => {
          events.push(`step:${reason}:${step.phase}:${step.title}`);
        },
        onCountdownBeep: (sec, step) => {
          events.push(`beep:${step.phase}:${sec}`);
        },
        onComplete: (summary) => {
          events.push(`complete:${summary.totalSeconds}:${summary.activeCount}`);
        },
      },
      { now: () => clock, tickIntervalMs: 999999 }
    );

    engine.start();
    assert.equal(engine.getState().step.phase, 'prep');

    // Step forward in 500ms increments up to completion (total 3 + 5 + 2 + 5 = 15s = 15000ms)
    for (let t = 0; t < 34; t++) {
      clock += 500;
      engine.tick();
    }

    assert.equal(engine.status, 'completed');
    assert.ok(events.includes('step:start:prep:Get Ready'));
    assert.ok(events.includes('step:advance:active:Jump Rope'));
    assert.ok(events.includes('step:advance:rest:Rest & Recover'));
    assert.ok(events.includes('step:advance:active:Plank'));
    assert.ok(events.includes('beep:active:3'));
    assert.ok(events.includes('beep:active:2'));
    assert.ok(events.includes('beep:active:1'));
    assert.ok(events.includes('complete:15:2'));

    engine.stop();
  });

  it('supports pause, resume, nextStep, and prevStep cleanly', () => {
    let clock = 0;
    const engine = new TimerEngine(
      {
        prepSeconds: 0,
        activeSeconds: 10,
        restSeconds: 5,
        rounds: 2,
        cycles: 1,
        cycleRestSeconds: 0,
        roundTitles: ['A', 'B'],
      },
      {},
      { now: () => clock, tickIntervalMs: 999999 }
    );

    engine.start();
    clock = 4000;
    engine.tick();
    engine.pause();
    assert.equal(engine.status, 'paused');
    assert.equal(engine.getState().stepRemainingMs, 6000);

    // Time passes while paused — remaining must NOT decrease
    clock = 20000;
    engine.resume();
    assert.equal(engine.getState().stepRemainingMs, 6000);

    engine.nextStep();
    assert.equal(engine.getState().step.phase, 'rest');

    // Within first 2s of rest, prevStep goes back to Round 1
    engine.prevStep();
    assert.equal(engine.getState().step.phase, 'active');
    assert.equal(engine.getState().step.title, 'A');

    engine.stop();
  });

  it('prepare() loads step 0 paused without cues and emits start when resumed', () => {
    let clock = 500;
    const events = [];
    const engine = new TimerEngine(
      {
        prepSeconds: 3,
        activeSeconds: 5,
        restSeconds: 0,
        rounds: 1,
        cycles: 1,
        cycleRestSeconds: 0,
        roundTitles: ['Kettlebell Swing'],
      },
      {
        onStepChange: (step, _prev, reason) => events.push(`${reason}:${step.phase}`),
      },
      { now: () => clock, tickIntervalMs: 999999 }
    );

    engine.prepare();
    assert.equal(engine.status, 'paused');
    assert.equal(engine.getState().awaitingStart, true);
    assert.equal(engine.getState().stepRemainingMs, 3000);
    assert.deepEqual(events, [], 'prepare() must not fire start cue before user presses play');

    // Time passing while waiting for user does not tick down
    clock = 5000;
    engine.tick();
    assert.equal(engine.getState().stepRemainingMs, 3000);

    // Pressing Play calls resume() -> emits start and begins counting down
    engine.resume();
    assert.equal(engine.status, 'running');
    assert.equal(engine.getState().awaitingStart, false);
    assert.deepEqual(events, ['start:prep']);

    clock = 6000;
    engine.tick();
    assert.equal(engine.getState().stepRemainingMs, 2000);

    engine.stop();
  });
});

describe('storage persistence', () => {
  it('seeds starter sessions once and saves, updates, loads, and deletes custom sessions', () => {
    const store = createMemoryStorage();
    const api = createStorage(store);

    const initial = api.listSessions();
    assert.equal(initial.length, 3);

    const saved = api.saveSession({
      name: 'Morning Sprint',
      config: {
        activeSeconds: 30,
        restSeconds: 15,
        rounds: 3,
        cycles: 2,
        prepSeconds: 5,
        cycleRestSeconds: 30,
        roundTitles: ['Sprint', 'Burpees', 'High Knees'],
      },
    });

    assert.equal(api.listSessions().length, 4);

    // Update existing session
    const updated = api.saveSession({
      id: saved.id,
      name: 'Morning Sprint Pro',
      config: { ...saved.config, activeSeconds: 45 },
    });
    assert.equal(updated.id, saved.id);
    assert.equal(api.listSessions().length, 4);
    assert.equal(
      api.listSessions().find((s) => s.id === saved.id).config.activeSeconds,
      45
    );

    // Delete session
    api.deleteSession(saved.id);
    assert.equal(api.listSessions().length, 3);

    // Save and reload draft
    api.saveDraft({ activeSessionId: null, config: updated.config });
    const draft = api.loadDraft();
    assert.equal(draft.activeSessionId, null);
    assert.equal(draft.config.activeSeconds, 45);
    assert.deepEqual(draft.config.roundTitles, ['Sprint', 'Burpees', 'High Knees']);
  });
});
