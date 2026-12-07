import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCueWavBytes, createCueWavDataUri } from '../js/audio.js';

describe('audio PCM WAV fallback synthesis', () => {
  it('generates valid RIFF/WAVE headers and non-zero samples for all cues', () => {
    const cues = ['tick', 'start_active', 'start_rest', 'start_cycle_rest', 'complete'];

    for (const cue of cues) {
      const bytes = buildCueWavBytes(cue);
      const header = String.fromCharCode(...bytes.slice(0, 4));
      const format = String.fromCharCode(...bytes.slice(8, 12));
      assert.equal(header, 'RIFF', `${cue} must start with RIFF`);
      assert.equal(format, 'WAVE', `${cue} must have WAVE header`);
      assert.ok(bytes.length > 44, `${cue} must contain PCM audio data`);

      // Ensure synthesized samples are actually audible (non-zero)
      const hasNonZero = bytes.slice(44).some((b) => b !== 0);
      assert.ok(hasNonZero, `${cue} must contain non-zero waveform samples`);

      const uri = createCueWavDataUri(cue);
      assert.ok(uri.startsWith('data:audio/wav;base64,'));
    }
  });

  it('generates a valid silent WAV for gesture priming', () => {
    const bytes = buildCueWavBytes('silence');
    assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
    assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE');
    assert.ok(bytes.slice(44).every((b) => b === 0), 'silence buffer should be zeroed');
  });
});
