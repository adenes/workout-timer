import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AudioCuePlayer } from '../js/audio.js';

function createMockAudioEnv({ initialState = 'interrupted', freezeFirstClock = false } = {}) {
  let htmlAudioUsed = false;
  let contextsCreated = 0;
  let contextsClosed = 0;
  let oscillatorsStarted = 0;
  let compressorCreated = false;

  const param = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });

  class FakeAudioContext {
    constructor() {
      contextsCreated++;
      this.instanceId = contextsCreated;
      this.state = this.instanceId === 1 ? initialState : 'running';
      this.currentTime = 1.0;
      this.destination = {};
      this.frozen = freezeFirstClock && this.instanceId === 1;
    }
    async resume() {
      this.state = 'running';
    }
    async close() {
      this.state = 'closed';
      contextsClosed++;
    }
    createBuffer() {
      return {};
    }
    createBufferSource() {
      return { buffer: null, connect() {}, start() {} };
    }
    createDynamicsCompressor() {
      compressorCreated = true;
      return {
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
        connect() {},
      };
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: param(),
        connect() {},
        start() {
          oscillatorsStarted++;
        },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: param(),
        connect() {},
      };
    }
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    emit(type, ev = {}) {
      for (const fn of docListeners.get(type) ?? []) fn(ev);
    },
  };
  const win = {
    AudioContext: FakeAudioContext,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    emit(type, ev = {}) {
      for (const fn of winListeners.get(type) ?? []) fn(ev);
    },
  };

  return {
    doc,
    win,
    FakeAudio: function () {
      htmlAudioUsed = true;
      throw new Error('HTML Audio must not be used');
    },
    stats: () => ({
      htmlAudioUsed,
      contextsCreated,
      contextsClosed,
      oscillatorsStarted,
      compressorCreated,
    }),
  };
}

describe('AudioCuePlayer non-exclusive mixing & app-switch recovery', () => {
  it('sets navigator.audioSession.type to ambient so background music is never paused', () => {
    const prevNavigator = globalThis.navigator;
    const fakeSession = { type: 'auto' };

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { audioSession: fakeSession },
    });

    try {
      const player = new AudioCuePlayer();
      assert.equal(fakeSession.type, 'ambient');
      player.setEnabled(true);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: prevNavigator,
      });
    }
  });

  it('recovers from iOS interrupted AudioContext and routes through limiter without HTML Audio', async () => {
    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;
    const prevAudio = globalThis.Audio;
    const env = createMockAudioEnv({ initialState: 'interrupted' });

    globalThis.window = env.win;
    globalThis.document = env.doc;
    globalThis.Audio = env.FakeAudio;

    try {
      const player = new AudioCuePlayer();
      player.play('start_active');
      await new Promise((r) => setTimeout(r, 15));

      const s = env.stats();
      assert.equal(s.htmlAudioUsed, false, 'Must never create/play HTMLAudioElement');
      assert.equal(s.compressorCreated, true, 'Should route audio through master dynamics limiter');
      assert.equal(s.oscillatorsStarted, 4, 'Should schedule all 4 start_active oscillators');
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDoc;
      globalThis.Audio = prevAudio;
    }
  });

  it('rebuilds AudioContext after switching to another app and back', () => {
    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;
    const env = createMockAudioEnv({ initialState: 'running' });

    globalThis.window = env.win;
    globalThis.document = env.doc;

    try {
      const player = new AudioCuePlayer();
      player.unlock();
      assert.equal(env.stats().contextsCreated, 1);

      // Simulate switching away to another app (Spotify / Messages) and returning
      env.doc.visibilityState = 'hidden';
      env.doc.emit('visibilitychange');
      assert.equal(player.needsRebuild, true);

      env.doc.visibilityState = 'visible';
      env.doc.emit('visibilitychange');

      assert.equal(env.stats().contextsClosed, 1, 'Old AudioContext should be closed on return');
      assert.equal(env.stats().contextsCreated, 2, 'Fresh AudioContext should be created on return');
      assert.equal(player.needsRebuild, false);
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDoc;
    }
  });

  it('detects and replaces a zombie AudioContext whose currentTime is frozen', async () => {
    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;
    const env = createMockAudioEnv({ initialState: 'running', freezeFirstClock: true });

    globalThis.window = env.win;
    globalThis.document = env.doc;

    try {
      const player = new AudioCuePlayer();
      player.unlock();
      assert.equal(env.stats().contextsCreated, 1);

      // Simulate >300ms passing while ctx.currentTime stays frozen at 1.0
      player.lastAudioWallMs -= 500;
      player.play('tick');
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(env.stats().contextsClosed, 1, 'Frozen zombie context should be closed');
      assert.equal(env.stats().contextsCreated, 2, 'Replacement AudioContext should be created');
      assert.equal(env.stats().oscillatorsStarted, 2, 'Tick cue should play on fresh context');
    } finally {
      globalThis.window = prevWindow;
      globalThis.document = prevDoc;
    }
  });
});
