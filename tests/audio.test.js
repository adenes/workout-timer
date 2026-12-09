import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AudioCuePlayer } from '../js/audio.js';

describe('AudioCuePlayer non-exclusive mixing & recovery', () => {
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

  it('recovers from iOS interrupted AudioContext and schedules tones without touching HTML Audio', async () => {
    const prevWindow = globalThis.window;
    const prevAudio = globalThis.Audio;
    let htmlAudioUsed = false;
    let oscillatorsStarted = 0;
    let compressorCreated = false;

    const param = () => ({
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
    });

    class FakeAudioContext {
      constructor() {
        this.state = 'interrupted';
        this.currentTime = 1.0;
        this.destination = {};
      }
      async resume() {
        this.state = 'running';
      }
      async close() {
        this.state = 'closed';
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

    globalThis.window = { AudioContext: FakeAudioContext };
    globalThis.Audio = function () {
      htmlAudioUsed = true;
      throw new Error('HTML Audio must not be used');
    };

    try {
      const player = new AudioCuePlayer();
      player.play('start_active');
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(htmlAudioUsed, false, 'Must never create/play HTMLAudioElement');
      assert.equal(compressorCreated, true, 'Should route audio through master dynamics limiter');
      assert.equal(oscillatorsStarted, 4, 'Should schedule all 4 start_active oscillators after resuming');
    } finally {
      globalThis.window = prevWindow;
      globalThis.Audio = prevAudio;
    }
  });
});
